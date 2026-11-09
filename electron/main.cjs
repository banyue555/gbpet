/**
 * Grok Pet — Electron 主进程
 *
 * 1. 所有运行数据与 Chromium 缓存强制写入 D:\antigravity task\grok-pet\user-data（不写 C 盘）。
 * 2. 透明、无边框、置顶、支持点击穿透的桌宠窗口 + 全局鼠标坐标轮询（眼睛全屏跟随鼠标）。
 * 3. 与 Grok 双向联动：
 *    - HTTP 接口 127.0.0.1:17321/hook 接收 ~/.grok/hooks 发来的实时生命周期事件
 *      （UserPromptSubmit / PreToolUse / PostToolUse / Stop / StopFailure / Notification 等）
 *    - 监控 Grok Bot 桌面端进程（D:\grok\Grok Bot\Grok Bot.exe）及日志活动，自动映射状态
 *    - 单击桌宠即可启动或前置激活 Grok Bot 桌面端窗口
 */
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const http = require('node:http')
const zlib = require('node:zlib')
const { spawn, execFile } = require('node:child_process')

// 强制把 userData / cache / sessionData 全部放在 D 盘项目目录内
const USER_DATA_DIR = path.join(__dirname, '..', 'user-data')
const CACHE_DIR = path.join(USER_DATA_DIR, 'Cache')
fs.mkdirSync(CACHE_DIR, { recursive: true })
const LOG_FILE = path.join(USER_DATA_DIR, 'main.log')
function log(...args) {
  try {
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${args.map(String).join(' ')}\n`)
  } catch {}
}
process.on('uncaughtException', (err) => log('UNCAUGHT', err && err.stack ? err.stack : err))
log('top of main.cjs')
app.setPath('userData', USER_DATA_DIR)
app.setPath('sessionData', path.join(USER_DATA_DIR, 'Session'))
app.setPath('cache', CACHE_DIR)
app.setPath('logs', path.join(USER_DATA_DIR, 'logs'))
app.setPath('crashDumps', path.join(USER_DATA_DIR, 'crashDumps'))
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu-sandbox')

const GROK_BOT_EXE = 'D:\\grok\\Grok Bot\\Grok Bot.exe'
const GROK_APPDATA = path.join(process.env.APPDATA || 'C:\\Users\\AuroraX.user\\AppData\\Roaming', 'Grok Bot')
const GROK_STATUS_JSON = path.join(GROK_APPDATA, 'desktop-status.json')
const GROK_OUTBOX_JSONL = path.join(GROK_APPDATA, 'dune-reliability', 'outbox.v1.jsonl')
const HOOK_PORT = 17321
const SETTINGS_FILE = path.join(USER_DATA_DIR, 'pet-settings.json')

const ALL_STATES = [
  { id: 'idle', label: '静止（经典黑球 + 眼睛随鼠标）' },
  { id: 'thinking', label: '思考中（三点脉冲）' },
  { id: 'wink', label: '眨眼 Wink' },
  { id: 'wide', label: '睁大眼 Wide' },
  { id: 'orbit', label: '星环环绕 Orbit' },
  { id: 'comet', label: '彗星尾迹 Comet' },
  { id: 'burst', label: '粒子绽放 Burst' },
  { id: 'notify', label: '蓝点通知 Notify' },
  { id: 'exclaim', label: '感叹号 Exclaim' },
  { id: 'alert', label: '警报摇晃 Alert' },
  { id: 'sleep', label: '睡眠呼吸 Sleep' },
  { id: 'play', label: '播放三角 Play' },
  { id: 'egg', label: '彩蛋变形 Egg' },
  { id: 'hexagon', label: '六边形 Hexagon' }
]

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))
  } catch {
    return {}
  }
}

function saveSettings(next) {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8')
  } catch {}
}

const settings = Object.assign(
  {
    followMouse: true,
    autoPlay: true,
    size: 84,
    color: 'encre',
    x: null,
    y: null
  },
  loadSettings()
)

let win = null
let tray = null
let isQuitting = false
let grokRunning = false
let lastHookAt = 0

/** 生成标准 32x32 PNG 托盘图标：黑圆球 + 两只倾斜 26° 的白胶囊眼（与截图一致） */
function createTrayImage() {
  const size = 32
  // PNG 过滤行：每行开头 1 字节 filter=0，后跟 size*4 字节 RGBA
  const raw = Buffer.alloc(size * (1 + size * 4))
  const cx = 15.5
  const cy = 15.5
  const R = 13.5
  const angle = 0
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  const eyes = [
    { ex: 13.0, ey: 14.2, hw: 1.5, hh: 2.8 },
    { ex: 18.2, ey: 14.2, hw: 1.5, hh: 2.8 }
  ]

  function inCapsule(px, py, e) {
    const dx = px - e.ex
    const dy = py - e.ey
    const rx = dx * cosA - dy * sinA
    const ry = dx * sinA + dy * cosA
    const clampedY = Math.max(-e.hh + e.hw, Math.min(e.hh - e.hw, ry))
    const dist = Math.hypot(rx, ry - clampedY)
    return dist <= e.hw
  }

  for (let y = 0; y < size; y++) {
    const rowOff = y * (1 + size * 4)
    raw[rowOff] = 0
    for (let x = 0; x < size; x++) {
      const idx = rowOff + 1 + x * 4
      const d = Math.hypot(x - cx, y - cy)
      if (d <= R + 0.5) {
        const alpha = d <= R - 0.5 ? 255 : Math.round((R + 0.5 - d) * 255)
        const isEye = eyes.some((e) => inCapsule(x, y, e))
        const v = isEye ? 255 : 12
        raw[idx] = v
        raw[idx + 1] = v
        raw[idx + 2] = v
        raw[idx + 3] = alpha
      }
    }
  }

  function crc32(buf) {
    let c = 0xffffffff
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i]
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
    }
    return (c ^ 0xffffffff) >>> 0
  }

  function chunk(type, data) {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length, 0)
    const t = Buffer.from(type, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
    return Buffer.concat([len, t, data, crc])
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
  return nativeImage.createFromBuffer(png)
}

function sendConfig() {
  if (!win || win.isDestroyed()) return
  win.webContents.send('pet:config', {
    followMouse: settings.followMouse,
    autoPlay: settings.autoPlay,
    size: settings.size,
    color: settings.color
  })
}

function sendGrokState(state, durationMs = 2800, event = 'manual') {
  if (!win || win.isDestroyed()) return
  win.webContents.send('pet:grok-event', { event, state, durationMs })
}

/** 启动或前置激活 Grok Bot 桌面端 */
function openOrFocusGrokBot() {
  const psScript = `
$proc = Get-Process -Name 'Grok Bot' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($proc) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
  if ([Win32]::IsIconic($proc.MainWindowHandle)) {
    [Win32]::ShowWindowAsync($proc.MainWindowHandle, 9) | Out-Null
  } else {
    [Win32]::ShowWindowAsync($proc.MainWindowHandle, 5) | Out-Null
  }
  [Win32]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
  exit 0
}
exit 1
`
  execFile(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
    { timeout: 3000 },
    (err) => {
      if (err) {
        if (fs.existsSync(GROK_BOT_EXE)) {
          const child = spawn(GROK_BOT_EXE, [], { detached: true, stdio: 'ignore' })
          child.unref()
          sendGrokState('orbit', 3400, 'launch_grok_bot')
        } else {
          shell.openExternal('grokbot://app')
        }
      }
    }
  )
}

/** 将 Grok Hook 事件名映射到 bloub 的 14 个动画状态 */
function mapHookEventToState(payload) {
  const raw = String(payload.hookEventName || payload.hook_event_name || payload.event || '').toLowerCase()
  const stateOverride = payload.state
  if (stateOverride && ALL_STATES.some((s) => s.id === stateOverride)) {
    return { state: stateOverride, durationMs: Number(payload.durationMs) || 3000 }
  }
  switch (raw) {
    case 'sessionstart':
    case 'session_start':
      return { state: 'orbit', durationMs: 3400 }
    case 'userpromptsubmit':
    case 'user_prompt_submit':
    case 'beforesubmitprompt':
      // 用户提交问题：进入持续思考动画，直到工具或完成事件到来（最长 45 秒兜底）
      return { state: 'thinking', durationMs: 45000 }
    case 'pretooluse':
    case 'pre_tool_use': {
      const tool = String(payload.toolName || payload.tool_name || '').toLowerCase()
      if (tool.includes('search') || tool.includes('web')) return { state: 'comet', durationMs: 12000 }
      return { state: 'orbit', durationMs: 15000 }
    }
    case 'posttooluse':
    case 'post_tool_use':
      return { state: 'thinking', durationMs: 20000 }
    case 'posttoolusefailure':
    case 'post_tool_use_failure':
    case 'permissiondenied':
    case 'permission_denied':
      return { state: 'exclaim', durationMs: 2600 }
    case 'stop':
      return { state: 'wink', durationMs: 2000 }
    case 'stopfailure':
    case 'stop_failure':
      return { state: 'alert', durationMs: 3000 }
    case 'stopcancelled':
    case 'stop_cancelled':
      return { state: 'wide', durationMs: 2000 }
    case 'subagentstart':
    case 'subagent_start':
      return { state: 'comet', durationMs: 12000 }
    case 'subagentstop':
    case 'subagent_stop':
      return { state: 'burst', durationMs: 2600 }
    case 'notification': {
      const ntype = String(payload.notificationType || payload.matcher || '').toLowerCase()
      if (ntype === 'idle_prompt') return { state: 'idle', durationMs: 0 }
      if (ntype === 'permission_prompt') return { state: 'exclaim', durationMs: 6000 }
      return { state: 'notify', durationMs: 2800 }
    }
    case 'sessionend':
    case 'session_end':
      return { state: 'sleep', durationMs: 3000 }
    default:
      return { state: 'wink', durationMs: 1800 }
  }
}

const DIST_DIR = path.join(__dirname, '..', 'dist')
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8'
}

/** 启动本地 HTTP 服务（127.0.0.1:17321）：同时提供前端静态资源与 Grok Hook 接收接口 */
function startHookServer() {
  const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    const urlPath = (req.url || '/').split('?')[0]

    if (req.method === 'GET' && urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, grokRunning, lastHookAt }))
      return
    }

    if (req.method === 'GET' && urlPath === '/debug-shot') {
      if (!win || win.isDestroyed()) {
        res.writeHead(503).end('no window')
        return
      }
      win.webContents.capturePage().then((img) => {
        const png = img.toPNG()
        res.writeHead(200, { 'Content-Type': 'image/png' })
        res.end(png)
      }).catch((e) => {
        res.writeHead(500).end(String(e))
      })
      return
    }

    if (req.method === 'POST') {
      let body = ''
      req.on('data', (chunk) => {
        if (body.length < 65536) body += chunk
      })
      req.on('end', () => {
        try {
          const payload = body ? JSON.parse(body) : {}
          lastHookAt = Date.now()
          const mapped = mapHookEventToState(payload)
          sendGrokState(mapped.state, mapped.durationMs, payload.hookEventName || payload.event || 'hook')
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{}')
      })
      return
    }

    if (req.method === 'GET') {
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '')
      const full = path.normalize(path.join(DIST_DIR, rel))
      if (full.startsWith(DIST_DIR) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full).toLowerCase()
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' })
        res.end(fs.readFileSync(full))
        return
      }
    }

    res.writeHead(404).end()
  })

  return new Promise((resolve) => {
    server.on('error', (err) => {
      log('hookServer error:', err)
      resolve()
    })
    server.listen(HOOK_PORT, '127.0.0.1', () => resolve())
  })
}

/** 监控 Grok Bot 桌面端进程存活与窗口/活动变化 */
function startGrokDesktopMonitor() {
  let prevRunning = false
  let lastPersistenceMtime = 0

  const checkStatus = () => {
    let pid = 0
    try {
      const st = JSON.parse(fs.readFileSync(GROK_STATUS_JSON, 'utf8'))
      pid = Number(st.pid) || 0
    } catch {}

    let alive = false
    if (pid > 0) {
      try {
        process.kill(pid, 0)
        alive = true
      } catch {}
    }

    if (alive !== prevRunning) {
      prevRunning = alive
      grokRunning = alive
      if (alive) {
        sendGrokState('orbit', 3400, 'grok_desktop_started')
      } else {
        sendGrokState('sleep', 2800, 'grok_desktop_stopped')
      }
    } else {
      grokRunning = alive
    }

    // 当 Grok Bot 桌面端写入持久化状态或日志时，若最近未触发 CLI hook，也让桌宠做出轻量呼应
    if (alive && Date.now() - lastHookAt > 4000) {
      try {
        const stat = fs.statSync(GROK_OUTBOX_JSONL)
        if (lastPersistenceMtime && stat.mtimeMs > lastPersistenceMtime) {
          sendGrokState('notify', 2200, 'grok_desktop_activity')
        }
        lastPersistenceMtime = stat.mtimeMs
      } catch {}
    }
  }

  checkStatus()
  setInterval(checkStatus, 2500)
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: grokRunning ? '打开 / 切换到 Grok Bot（运行中）' : '启动 Grok Bot 桌面端',
      click: () => openOrFocusGrokBot()
    },
    { type: 'separator' },
    {
      label: '眼睛跟随鼠标',
      type: 'checkbox',
      checked: settings.followMouse,
      click: (item) => {
        settings.followMouse = item.checked
        saveSettings(settings)
        sendConfig()
      }
    },
    {
      label: '闲置时偶尔做动态动作',
      type: 'checkbox',
      checked: settings.autoPlay,
      click: (item) => {
        settings.autoPlay = item.checked
        saveSettings(settings)
        sendConfig()
      }
    },
    {
      label: '立即做一个动作',
      submenu: ALL_STATES.map((s) => ({
        label: s.label,
        click: () => sendGrokState(s.id, s.id === 'idle' ? 0 : 3200, 'menu')
      }))
    },
    {
      label: '桌宠尺寸',
      submenu: [
        { label: '迷你 (64px)', type: 'radio', checked: settings.size === 64, click: () => setPetSize(64) },
        { label: '小巧 (84px)', type: 'radio', checked: settings.size === 84, click: () => setPetSize(84) },
        { label: '适中 (108px)', type: 'radio', checked: settings.size === 108, click: () => setPetSize(108) },
        { label: '较大 (136px)', type: 'radio', checked: settings.size === 136, click: () => setPetSize(136) }
      ]
    },
    { type: 'separator' },
    {
      label: '显示 / 重置回右下角',
      click: () => {
        if (!win) return
        const winSide = Math.round(settings.size * 1.45)
        const pos = defaultPosition(winSide)
        win.setPosition(pos.x, pos.y)
        settings.x = pos.x
        settings.y = pos.y
        saveSettings(settings)
        win.showInactive()
        win.setAlwaysOnTop(true, 'screen-saver')
      }
    },
    {
      label: '退出桌宠',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
}

function setPetSize(size) {
  settings.size = size
  saveSettings(settings)
  if (win && !win.isDestroyed()) {
    const winSide = Math.round(size * 1.45)
    win.setSize(winSide, winSide)
  }
  sendConfig()
}

function defaultPosition(winSide) {
  const display = screen.getPrimaryDisplay()
  const wa = display.workArea
  const sw = wa && wa.width > 100 ? wa.width : 1280
  const sh = wa && wa.height > 100 ? wa.height : 720
  const ox = wa ? wa.x : 0
  const oy = wa ? wa.y : 0
  return {
    x: ox + sw - winSide - 40,
    y: oy + sh - winSide - 40
  }
}

function clampToVisibleDisplay(x, y, winSide) {
  const displays = screen.getAllDisplays()
  const visible = displays.some((d) => {
    const b = d.workArea
    return b.width > 100 && b.height > 100 && x >= b.x - 40 && y >= b.y - 40 && x + winSide <= b.x + b.width + 40 && y + winSide <= b.y + b.height + 40
  })
  if (visible) return { x, y }
  return defaultPosition(winSide)
}

function createWindow() {
  const winSide = Math.round(settings.size * 1.45)
  const fallback = defaultPosition(winSide)
  const rawX = typeof settings.x === 'number' ? settings.x : fallback.x
  const rawY = typeof settings.y === 'number' ? settings.y : fallback.y
  const { x, y } = clampToVisibleDisplay(rawX, rawY, winSide)
  log('display workArea=', JSON.stringify(screen.getPrimaryDisplay().workArea), 'chosen pos=', x, y)

  win = new BrowserWindow({
    x,
    y,
    width: winSide,
    height: winSide,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.setIgnoreMouseEvents(true, { forward: true })

  win.webContents.on('console-message', (_e, level, msg) => {
    log(`renderer[${level}]:`, msg)
  })
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log('did-fail-load:', code, desc, url)
  })

  win.loadURL(`http://127.0.0.1:${HOOK_PORT}/`)
  win.once('ready-to-show', () => {
    log('ready-to-show bounds=', JSON.stringify(win.getBounds()))
    win.showInactive()
  })

  win.webContents.on('did-finish-load', () => {
    sendConfig()
  })

  // 30fps 全局屏幕鼠标追踪：即使鼠标在别的窗口打字/看网页，桌宠的眼睛也会跟着看过去
  setInterval(() => {
    if (!win || win.isDestroyed()) return
    const pt = screen.getCursorScreenPoint()
    const b = win.getBounds()
    const cx = b.x + b.width / 2
    const cy = b.y + b.height / 2
    const disp = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(cy) })
    const halfW = Math.max(240, disp.bounds.width * 0.45)
    const halfH = Math.max(200, disp.bounds.height * 0.45)
    const nx = Math.max(-1, Math.min(1, (pt.x - cx) / halfW))
    const ny = Math.max(-1, Math.min(1, (pt.y - cy) / halfH))
    const inside = Math.hypot(pt.x - cx, pt.y - cy) <= settings.size * 0.36
    win.webContents.send('pet:tick', {
      nx,
      ny,
      inside,
      grokRunning,
      grokActive: Date.now() - lastHookAt < 8000
    })
  }, 33)
}

const gotLock = app.requestSingleInstanceLock()
log('gotLock=', gotLock)
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      const winSide = Math.round(settings.size * 1.45)
      const pos = defaultPosition(winSide)
      win.setPosition(pos.x, pos.y)
      settings.x = pos.x
      settings.y = pos.y
      saveSettings(settings)
      win.showInactive()
      win.setAlwaysOnTop(true, 'screen-saver')
      sendGrokState('wink', 1600, 'second_instance')
    }
  })

  app.whenReady().then(async () => {
    log('whenReady fired')
    try {
      await startHookServer()
      log('startHookServer ok')
      createWindow()
      log('createWindow ok')
      startGrokDesktopMonitor()
      log('startGrokDesktopMonitor ok')
      tray = new Tray(createTrayImage())
      log('tray ok')
    } catch (e) {
      log('ERR in whenReady:', e && e.stack ? e.stack : e)
    }
    if (tray) {
      tray.setToolTip('Grok 桌宠（单击切换 Grok Bot · 右键菜单）')
      tray.on('click', () => openOrFocusGrokBot())
      tray.on('right-click', () => tray.popUpContextMenu(buildMenu()))
    }

    ipcMain.on('pet:ignore-mouse', (_e, ignore) => {
      if (!win || win.isDestroyed()) return
      win.setIgnoreMouseEvents(Boolean(ignore), { forward: true })
    })

    ipcMain.on('pet:move-by', (_e, { dx, dy }) => {
      if (!win || win.isDestroyed()) return
      const b = win.getBounds()
      const nx = Math.round(b.x + (Number(dx) || 0))
      const ny = Math.round(b.y + (Number(dy) || 0))
      win.setPosition(nx, ny)
      settings.x = nx
      settings.y = ny
      saveSettings(settings)
    })

    ipcMain.on('pet:open-grok', () => openOrFocusGrokBot())

    ipcMain.on('pet:context-menu', () => {
      if (!win || win.isDestroyed()) return
      buildMenu().popup({ window: win })
    })
  })

  app.on('will-quit', () => log('will-quit'))
  app.on('quit', (_e, code) => log('quit code=', code))
  app.on('render-process-gone', (_e, _wc, details) => log('render-process-gone', JSON.stringify(details)))
  app.on('child-process-gone', (_e, details) => log('child-process-gone', JSON.stringify(details)))

  app.on('before-quit', () => {
    log('before-quit')
    isQuitting = true
  })

  app.on('window-all-closed', (e) => {
    log('window-all-closed isQuitting=', isQuitting)
    if (!isQuitting) e.preventDefault()
  })
}
