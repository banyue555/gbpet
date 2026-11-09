<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import PetBot, { type LookInput } from './PetBot.vue'
import { STATE_BY_ID, type StateId } from '@/bot/states'

interface PetApi {
  onTick: (cb: (data: { nx: number; ny: number; inside: boolean; grokRunning: boolean; grokActive: boolean }) => void) => void
  onGrokEvent: (cb: (evt: { event: string; state?: StateId; durationMs?: number }) => void) => void
  onConfig: (cb: (cfg: { followMouse: boolean; autoPlay: boolean; size: number; color: string }) => void) => void
  setIgnoreMouse: (ignore: boolean) => void
  moveWindowBy: (dx: number, dy: number) => void
  openGrok: () => void
  showContextMenu: () => void
}

declare global {
  interface Window {
    petApi?: PetApi
  }
}

const state = ref<StateId>('idle')
const look = ref<LookInput | null>({ nx: 0, ny: 0 })
const followMouse = ref(true)
const autoPlay = ref(true)
const petSize = ref(84)
const petColor = ref('encre')
const grokRunning = ref(false)

/** 状态机：当 Grok 发来事件或双击/随机触发动作时，保持一段时间再回到 idle */
let holdTimer: ReturnType<typeof setTimeout> | null = null
let lockedByGrok = false

function playState(next: StateId, holdMs?: number, fromGrok = false) {
  if (holdTimer) {
    clearTimeout(holdTimer)
    holdTimer = null
  }
  lockedByGrok = fromGrok
  state.value = next
  const def = STATE_BY_ID.get(next)
  const duration = holdMs ?? (def ? def.duration * 1000 : 2400)
  if (next !== 'idle' && duration > 0) {
    holdTimer = setTimeout(() => {
      lockedByGrok = false
      state.value = 'idle'
    }, duration)
  }
}

/** 闲置时的鲜活小动作：每隔一段时间做个 wink / wide / orbit 等动态表情，然后回到你截图里的经典圆球 */
const IDLE_FUN_STATES: StateId[] = ['wink', 'wide', 'orbit', 'thinking', 'comet', 'play', 'burst']
let funTimer: ReturnType<typeof setTimeout> | null = null

function scheduleFun() {
  if (funTimer) clearTimeout(funTimer)
  const waitMs = 18000 + Math.random() * 20000
  funTimer = setTimeout(() => {
    if (autoPlay.value && state.value === 'idle' && !lockedByGrok) {
      const pick = IDLE_FUN_STATES[Math.floor(Math.random() * IDLE_FUN_STATES.length)]!
      playState(pick)
    }
    scheduleFun()
  }, waitMs)
}

/* ------------------------------------------------ 交互：拖拽 / 单击唤醒 Grok / 双击做动作 / 右键菜单 */

let dragging = false
let moved = false
let startScreenX = 0
let startScreenY = 0
let clickTimer: ReturnType<typeof setTimeout> | null = null

function onPointerEnter() {
  window.petApi?.setIgnoreMouse(false)
}

function onPointerLeave() {
  if (!dragging) window.petApi?.setIgnoreMouse(true)
}

function onPointerDown(e: PointerEvent) {
  if (e.button === 2) {
    window.petApi?.showContextMenu()
    return
  }
  if (e.button !== 0) return
  dragging = true
  moved = false
  startScreenX = e.screenX
  startScreenY = e.screenY
  ;(e.currentTarget as HTMLElement)?.setPointerCapture(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (!dragging) return
  const dx = e.screenX - startScreenX
  const dy = e.screenY - startScreenY
  if (!moved && Math.hypot(dx, dy) > 4) moved = true
  if (moved) {
    startScreenX = e.screenX
    startScreenY = e.screenY
    window.petApi?.moveWindowBy(dx, dy)
  }
}

function onPointerUp(e: PointerEvent) {
  if (!dragging) return
  dragging = false
  ;(e.currentTarget as HTMLElement)?.releasePointerCapture(e.pointerId)
  if (moved) return

  // 区分单击（打开/唤醒 Grok Bot 桌面端）与双击（摸摸头做动作）
  if (clickTimer) {
    clearTimeout(clickTimer)
    clickTimer = null
    const fun: StateId[] = ['wink', 'burst', 'orbit', 'wide', 'comet', 'exclaim']
    const next = fun[Math.floor(Math.random() * fun.length)]!
    playState(next)
  } else {
    clickTimer = setTimeout(() => {
      clickTimer = null
      playState('wink', 1600)
      window.petApi?.openGrok()
    }, 230)
  }
}

onMounted(() => {
  scheduleFun()

  window.petApi?.onTick((data) => {
    grokRunning.value = data.grokRunning
    if (followMouse.value) {
      look.value = { nx: data.nx, ny: data.ny }
    } else {
      look.value = null
    }
  })

  window.petApi?.onGrokEvent((evt) => {
    if (evt.state) {
      playState(evt.state, evt.durationMs, evt.state !== 'idle')
    }
  })

  window.petApi?.onConfig((cfg) => {
    followMouse.value = cfg.followMouse
    autoPlay.value = cfg.autoPlay
    petSize.value = cfg.size
    petColor.value = cfg.color
    if (!cfg.followMouse) look.value = null
  })
})

onBeforeUnmount(() => {
  if (holdTimer) clearTimeout(holdTimer)
  if (funTimer) clearTimeout(funTimer)
})
</script>

<template>
  <div class="stage">
    <div
      class="hitbox"
      @pointerenter="onPointerEnter"
      @pointerleave="onPointerLeave"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @contextmenu.prevent
    >
      <PetBot :size="petSize" :state="state" :look="look" :color="petColor" paper="#ffffff" />
      <span
        v-if="grokRunning"
        class="badge"
        :style="{ right: `${Math.round(petSize * 0.16)}px`, bottom: `${Math.round(petSize * 0.15)}px` }"
        title="Grok Bot 正在运行 · 单击切换 / 双击互动 / 右键菜单"
      />
    </div>
  </div>
</template>

<style scoped>
.stage {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.hitbox {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  cursor: grab;
  filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.22));
}

.hitbox:active {
  cursor: grabbing;
}

.badge {
  position: absolute;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #22c55e;
  box-shadow: 0 0 0 1.5px #ffffff;
  pointer-events: none;
}
</style>
