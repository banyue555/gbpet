# gbpet · Grok 桌宠

**简体中文** | [English](README.en.md)

一个基于 **Electron + Vue 3 + TypeScript** 的 Windows 桌面宠物。以黑色圆球和白色眼睛为主角，让它在桌面上跟随你的鼠标、做出小动作，并通过动画反馈 Grok Bot 的工作状态。

桌宠的 SVG 形象和动画引擎基于 **bloub**，使用 Vite 构建。

## 功能

- **桌面陪伴**：透明、无边框、置顶窗口，空白区域支持鼠标点击穿透，不占用任务栏位置。
- **眼睛跟随**：即使鼠标移到其他窗口，桌宠也会跟随鼠标方向看过去，可在右键菜单中关闭。
- **拖拽与互动**：拖动调整位置，双击随机触发表情，闲置时偶尔做小动作。
- **14 种动画状态**：静止、思考、眨眼、睁眼、星环、彗星、粒子绽放、通知、感叹号、警报、睡眠、播放、彩蛋和六边形。
- **Grok Bot 联动**：单击打开或切换 Grok Bot；接收 Hook 事件，将提问、工具调用、完成、失败和通知等状态转成动画。
- **托盘与设置**：支持 64、84、108、136 px 四档尺寸，可手动播放动作、重置位置或退出；位置与设置会保存在本地。

## 快速开始

当前桌面联动使用 Windows PowerShell 和 Windows 窗口接口，按 **Windows 环境**使用。准备好 Git、Node.js 和 npm；Node.js 可使用 22.12.0 或以上版本，以满足当前 Vite 依赖要求。

```powershell
git clone https://github.com/banyue555/gbpet.git
cd gbpet
npm install
npm start
```

`npm start` 会先构建前端，再启动桌宠。仓库为私有时，克隆需要具有访问权限的 GitHub 账号。

| 命令 | 用途 |
| --- | --- |
| `npm run build` | 构建前端，输出到 `dist/` |
| `npm start` | 构建前端并启动 Electron |
| `npm run pet` | 直接启动 Electron，需已有 `dist/` |

安装依赖并完成首次构建后，也可以双击项目中的 `启动桌宠.bat`。修改前端代码后，需要重新构建才能看到变化。

仓库同时保留了 `pnpm-lock.yaml`。如使用 pnpm，请先将 `pnpm-workspace.yaml` 中 `allowBuilds.electron` 的占位文字改为布尔值 `true`，允许安装 Electron 所需的运行文件，再安装依赖。

## 怎么玩

| 操作 | 效果 |
| --- | --- |
| 单击桌宠或托盘图标 | 打开或切换到 Grok Bot |
| 双击桌宠 | 随机播放一个互动动作 |
| 按住左键拖动 | 移动桌宠，并保存位置 |
| 右键桌宠或托盘图标 | 调整尺寸、鼠标跟随、闲置动作，或手动选择动画 |
| 菜单「显示 / 重置回右下角」 | 将桌宠移回主屏幕右下角 |
| 菜单「退出桌宠」 | 关闭程序 |

## 与 Grok Bot 联动

桌宠可以独立显示和互动；打开 Grok Bot、监控运行状态等功能需要本机安装并配置 Grok Bot。

### 桌面端路径

当前代码在 `electron/main.cjs` 中使用以下配置：

- `GROK_BOT_EXE`：默认是 `D:\grok\Grok Bot\Grok Bot.exe`。如果安装位置不同，请修改该常量。
- 运行状态：读取 `%APPDATA%\Grok Bot\desktop-status.json` 中的进程 ID。
- 活动反馈：观察 `%APPDATA%\Grok Bot\dune-reliability\outbox.v1.jsonl` 的更新时间。

这些状态文件由 Grok Bot 端提供；若对应版本没有生成它们，桌面运行状态和活动反馈可能无法显示。找不到默认可执行文件时，程序会尝试通过 `grokbot://app` 协议打开应用。

### Hook 事件

项目提供 `grok-hooks/grok-pet.json` 配置样例，可按所用 Grok 客户端的 Hook 配置方式接入。该文件不会在启动桌宠时自动安装。

启动后，桌宠在 `127.0.0.1:17321` 提供本地服务：

- `POST /hook`：接收事件并播放相应动画。
- `GET /health`：查看服务状态。

例如，在桌宠运行时用 PowerShell 发送一个思考事件：

```powershell
Invoke-RestMethod -Uri 'http://127.0.0.1:17321/hook' -Method Post -ContentType 'application/json' -Body '{"event":"UserPromptSubmit"}'
```

也可以用 `state` 和 `durationMs` 指定动作，例如 `{"state":"wink","durationMs":2000}`。本地端口 `17321` 需要保持可用。

## 项目结构

```text
electron/       Electron 主进程、窗口、托盘、Hook 服务与预加载桥接
src/App.vue     桌宠交互、配置同步与状态切换
src/PetBot.vue  SVG 桌宠渲染组件
src/bot/        动画引擎、形状、表情与状态定义
grok-hooks/     Grok Hook 配置样例
third_party/    第三方许可声明
启动桌宠.bat    Windows 快捷启动脚本
```

程序的设置、日志与 Chromium 缓存放在项目内的 `user-data/`；主日志是 `user-data/main.log`，设置文件是 `user-data/pet-settings.json`。`node_modules/`、`dist/` 和 `user-data/` 均已加入 `.gitignore`，不会随源码上传。

## 致谢

感谢 bloub 提供的 SVG 形象和动画实现。相关代码的 MIT 许可及版权声明保留在 [third_party/bloub-LICENSE.txt](third_party/bloub-LICENSE.txt)。
