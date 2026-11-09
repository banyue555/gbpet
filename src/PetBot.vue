<script setup lang="ts">
/**
 * 桌宠版的 bloub 头像。
 *
 * 由 bloub 的 BloubBot.vue 精简而来：去掉了时间轴/导出/多语言，只保留
 * “一个状态 + 全局鼠标注视”。动画本身完全交给 bloub 的 BotEngine
 * （src/bot/，原样复制，MIT 许可，见 third_party/bloub-LICENSE.txt）。
 */
import { computed, onBeforeUnmount, onMounted, shallowRef, triggerRef, watch } from 'vue'
import { NOTIF_BLUE } from '@/bot/decor'
import { BotEngine, type BotFrame } from '@/bot/engine'
import { clamp, easings } from '@/bot/math'
import { EYE_H, EYE_SPLIT, EYE_W } from '@/bot/face'
import type { BotExpression } from '@/bot/expressions'
import { COLOR_BY_ID, DEFAULT_COLOR, DEFAULT_SHAPE, SHAPE_BY_ID, mixHex } from '@/bot/skins'
import { DEMI_VIEWBOX, RAYON } from '@/bot/repere'
import { STATE_BY_ID, type StateId } from '@/bot/states'

export interface LookInput {
  /** 鼠标相对桌宠中心的水平方向，-1..1（右为正） */
  nx: number
  /** 垂直方向，-1..1（屏幕向下为正） */
  ny: number
}

const props = withDefaults(
  defineProps<{
    size?: number
    state?: StateId
    /** null = 不跟随，眼睛回到 bloub 原本的自然漂移 */
    look?: LookInput | null
    color?: string
    /** 眼睛是“挖空”的洞，透出这个颜色。桌宠窗口透明，所以显式给白色。 */
    paper?: string
  }>(),
  {
    size: 150,
    state: 'idle',
    look: null,
    color: DEFAULT_COLOR,
    paper: '#ffffff'
  }
)

const R = RAYON
const VB = DEMI_VIEWBOX

const ink = computed(() => COLOR_BY_ID.get(props.color)?.hex ?? '#0a0a0c')
const shapeRadii = SHAPE_BY_ID.get(DEFAULT_SHAPE)?.radii ?? null
// 头部 roll 置 0，让平时静止与鼠标跟随时眼睛保持端正不歪斜
const expression: BotExpression = {
  id: 'neutre',
  gaze: { yaw: 0, pitch: 8, roll: 0 },
  split: EYE_SPLIT,
  eyes: [
    { w: EYE_W, h: EYE_H, tilt: 0, open: 1 },
    { w: EYE_W, h: EYE_H, tilt: 0, open: 1 }
  ]
}

const engine = new BotEngine(R, props.state, shapeRadii, expression)
const frame = shallowRef<BotFrame>(engine.sample(0))
const uid = Math.random().toString(36).slice(2, 8)
const maskId = `pet-mask-${uid}`

let raf = 0
let last = 0
let clock = 0

watch(
  () => props.state,
  (id) => {
    if (engine.state !== id) engine.setState(id, clock)
  }
)

/* ------------------------------------------------ 眼睛跟随鼠标 */

/** 注视角度上限（度）。比 bloub 网页版略大，桌面上要看得出来在“看你”。 */
const YAW_MAX = 30
const PITCH_MAX = 22
/** 鼠标在正中时视线略微上抬，显得精神 */
const PITCH_REST = 6
/** 开始/停止跟随时的过渡时长（秒） */
const EASE_IN = 0.45

let aiming = false
let aimSince = 0
let lastNx = NaN
let lastNy = NaN

function aim() {
  const canLook = props.look !== null && STATE_BY_ID.get(props.state)?.baseFace
  if (!canLook) {
    if (aiming) {
      engine.setLook(null, clock, EASE_IN)
      aiming = false
      lastNx = NaN
      lastNy = NaN
    }
    return
  }
  if (!aiming) {
    aimSince = clock
    aiming = true
  }
  const { nx, ny } = props.look!
  const entryProgress = clamp((clock - aimSince) / EASE_IN)
  // 仅当目标坐标变化或在刚进入跟随的过渡期内调用 setLook，避免每帧重置 lookMorph 计时导致视线停滞
  if (Math.abs(nx - lastNx) > 0.002 || Math.abs(ny - lastNy) > 0.002 || entryProgress < 1) {
    lastNx = nx
    lastNy = ny
    engine.setLook(
      {
        yaw: clamp(nx, -1, 1) * YAW_MAX,
        pitch: PITCH_REST - clamp(ny, -1, 1) * PITCH_MAX,
        mix: easings.easeOutCubic(entryProgress),
        spin: 0,
        wander: 0
      },
      clock
    )
  }
}

function tick(ms: number) {
  raf = requestAnimationFrame(tick)
  const dt = last ? Math.min((ms - last) / 1000, 0.064) : 0
  last = ms
  clock += dt
  aim()
  frame.value = engine.sample(clock)
  triggerRef(frame)
}

onMounted(() => {
  raf = requestAnimationFrame(tick)
})
onBeforeUnmount(() => cancelAnimationFrame(raf))

function dotAttrs(dot: BotFrame['dots'][number]) {
  const fill =
    dot.color ?? (dot.depth === undefined ? ink.value : mixHex(props.paper, ink.value, dot.depth))
  const common = { fill, opacity: dot.opacity }
  return dot.d
    ? {
        ...common,
        d: dot.d,
        transform: `translate(${dot.x} ${dot.y}) rotate(${dot.rot ?? 0}) scale(${R})`
      }
    : { ...common, cx: dot.x, cy: dot.y, r: dot.r }
}
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    :viewBox="`${-VB} ${-VB} ${VB * 2} ${VB * 2}`"
    role="img"
    aria-label="Grok pet"
  >
    <defs>
      <mask :id="maskId" maskUnits="userSpaceOnUse" :x="-VB" :y="-VB" :width="VB * 2" :height="VB * 2">
        <path :d="frame.bodyPath" fill="#fff" />
        <path
          v-for="(eye, i) in frame.eyes"
          :key="i"
          :d="eye.d"
          :transform="eye.matrix"
          :opacity="eye.alpha"
          fill="#000"
        />
        <circle v-if="frame.notch" :cx="frame.notch.x" :cy="frame.notch.y" :r="frame.notch.r" fill="#000" />
      </mask>

      <linearGradient
        v-for="arc in frame.arcs"
        :id="`${uid}-${arc.id}`"
        :key="arc.id"
        gradientUnits="userSpaceOnUse"
        :x1="arc.grad.x1"
        :y1="arc.grad.y1"
        :x2="arc.grad.x2"
        :y2="arc.grad.y2"
      >
        <stop
          v-for="(c, i) in arc.grad.stops"
          :key="i"
          :offset="i / (arc.grad.stops.length - 1)"
          :stop-color="c"
        />
      </linearGradient>
    </defs>

    <g fill="none" stroke-linecap="round">
      <path
        v-for="arc in frame.arcs"
        :key="`b${arc.id}`"
        :d="arc.back"
        :stroke="`url(#${uid}-${arc.id})`"
        :stroke-width="arc.width"
        :opacity="arc.opacity"
      />
    </g>

    <g v-if="frame.dotsBehind">
      <component :is="dot.d ? 'path' : 'circle'" v-for="(dot, i) in frame.dots" :key="`pb${i}`" v-bind="dotAttrs(dot)" />
    </g>

    <g :opacity="frame.bodyAlpha">
      <!-- 眼睛是挖空的洞：下面垫一层与身体同形的 paper 色，洞里才是白色而不是桌面 -->
      <path :d="frame.bodyPath" :fill="props.paper" />
      <g :mask="`url(#${maskId})`">
        <rect :x="-VB" :y="-VB" :width="VB * 2" :height="VB * 2" :fill="ink" />
      </g>
    </g>

    <g v-if="!frame.dotsBehind">
      <component :is="dot.d ? 'path' : 'circle'" v-for="(dot, i) in frame.dots" :key="`pf${i}`" v-bind="dotAttrs(dot)" />
    </g>

    <circle v-if="frame.notif" :cx="frame.notif.x" :cy="frame.notif.y" :r="frame.notif.r" :fill="NOTIF_BLUE" />

    <g fill="none" stroke-linecap="round">
      <path
        v-for="arc in frame.arcs"
        :key="`f${arc.id}`"
        :d="arc.front"
        :stroke="`url(#${uid}-${arc.id})`"
        :stroke-width="arc.width"
        :opacity="arc.opacity"
      />
    </g>
  </svg>
</template>
