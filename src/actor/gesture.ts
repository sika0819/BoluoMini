/**
 * Local offsets on the idle pose. A quaternion is post-multiplied, so it
 * swings the bone around its own axes. Hips local Y is up, local Z is the face.
 * Lifts were measured so the lowest posed vertex meets the idle sole.
 */

const HIPS = 2
const CHEST = 3
const LEFT_ARM = 4
const RIGHT_ARM = 5
const LEFT_FOOT = 6
const RIGHT_FOOT = 7
/** Hip-local left foot, Y up. The spin keeps this joint on the ground. */
const LEFT_FOOT_X = -0.127

export const WAVE_DURATION = 1.4

/** Chest of the idle pose, in actor space before scale. */
export const STAND_AIM = [-0.011, 0.727, 0.053] as const

export interface BonePose {
  node: number
  q: readonly [number, number, number, number]
  t: readonly [number, number, number]
}

export interface GesturePose {
  bones: readonly BonePose[]
  /** World metres added with the gesture blend so the body meets the ground. */
  lift: number
  aim: readonly [number, number, number]
}

const ZERO = [0, 0, 0] as const

function axisAngle(x: number, y: number, z: number, angle: number): [number, number, number, number] {
  const half = angle * 0.5
  const s = Math.sin(half)
  const len = Math.hypot(x, y, z) || 1
  return [x / len * s, y / len * s, z / len * s, Math.cos(half)]
}

function mulQuat(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): [number, number, number, number] {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

function slerp(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  t: number,
): [number, number, number, number] {
  let bx = b[0]
  let by = b[1]
  let bz = b[2]
  let bw = b[3]
  let dot = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw
  if (dot < 0) {
    bx = -bx
    by = -by
    bz = -bz
    bw = -bw
    dot = -dot
  }
  let s0: number
  let s1: number
  if (dot > 0.9995) {
    s0 = 1 - t
    s1 = t
  } else {
    const theta = Math.acos(Math.min(1, dot))
    const sin = Math.sin(theta)
    s0 = Math.sin((1 - t) * theta) / sin
    s1 = Math.sin(t * theta) / sin
  }
  const x = a[0] * s0 + bx * s1
  const y = a[1] * s0 + by * s1
  const z = a[2] * s0 + bz * s1
  const w = a[3] * s0 + bw * s1
  const len = Math.hypot(x, y, z, w) || 1
  return [x / len, y / len, z / len, w / len]
}

/** Right arm, local X. 2.25 lifts it; extra X swings it in and out. */
const RAISE = axisAngle(1, 0, 0, 2.25)
const WAVE_IN = mulQuat(RAISE, axisAngle(1, 0, 0, 0.75))
const WAVE_OUT = mulQuat(RAISE, axisAngle(1, 0, 0, -0.7))
const IDENTITY: [number, number, number, number] = [0, 0, 0, 1]

const WAVE_KEYS: { t: number; q: readonly [number, number, number, number] }[] = [
  { t: 0, q: IDENTITY },
  { t: 0.22, q: RAISE },
  { t: 0.4, q: WAVE_IN },
  { t: 0.58, q: WAVE_OUT },
  { t: 0.76, q: WAVE_IN },
  { t: 0.94, q: WAVE_OUT },
  { t: 1.12, q: RAISE },
  { t: WAVE_DURATION, q: IDENTITY },
]

function waveArm(time: number): readonly [number, number, number, number] {
  const t = Math.max(0, Math.min(WAVE_DURATION, time))
  let i = 0
  while (i < WAVE_KEYS.length - 2 && WAVE_KEYS[i + 1].t < t) i++
  const a = WAVE_KEYS[i]
  const b = WAVE_KEYS[i + 1]
  const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0
  return slerp(a.q, b.q, u)
}

export function wavePose(time: number): GesturePose {
  return {
    bones: [{ node: RIGHT_ARM, q: waveArm(time), t: ZERO }],
    lift: 0,
    aim: STAND_AIM,
  }
}

const FOOT_SIT = axisAngle(1, 0, 0, -1.35)

/**
 * Hips drop, torso stays upright, feet swing out in front.
 * The old pose pitched the face upward and folded the feet backward.
 */
export const SIT: GesturePose = {
  bones: [
    { node: HIPS, q: IDENTITY, t: [0, -0.2, 0] },
    { node: LEFT_FOOT, q: FOOT_SIT, t: [0, 0.08, 0.12] },
    { node: RIGHT_FOOT, q: FOOT_SIT, t: [0, 0.08, 0.12] },
  ],
  lift: 0.223,
  aim: [-0.011, 0.527, 0.053],
}

/** Blender jump: hips up, feet tucked, both arms raised. Height comes from the hop. */
export const JUMP: GesturePose = {
  bones: [
    { node: HIPS, q: IDENTITY, t: [0, 0.08, 0] },
    { node: LEFT_FOOT, q: eulerXYZ(0.9, 0, 0.15), t: ZERO },
    { node: RIGHT_FOOT, q: eulerXYZ(0.9, 0, -0.15), t: ZERO },
    { node: LEFT_ARM, q: eulerXYZ(0.2, 0.4, 1.1), t: ZERO },
    { node: RIGHT_ARM, q: eulerXYZ(0.2, -0.4, -1.1), t: ZERO },
  ],
  lift: 0,
  aim: [-0.011, 0.807, 0.053],
}

/** Blender XYZ euler. Applied as Rz * Ry * Rx in the bone's local frame. */
function eulerXYZ(x: number, y: number, z: number): [number, number, number, number] {
  return mulQuat(axisAngle(0, 0, 1, z), mulQuat(axisAngle(0, 1, 0, y), axisAngle(1, 0, 0, x)))
}

const FLOP = axisAngle(1, 0, 0, 0.9)
const FOOT_REST = axisAngle(1, 0, 0, 0.25)

export type DanceKind = 'wobble' | 'jelly' | 'leaf' | 'spin' | 'belly' | 'roll'

/** How long one play of each dance lasts. Wobble loops until the pilot stops it. */
export const DANCE_DURATION: Record<DanceKind, number> = {
  wobble: 1.1,
  jelly: 0.7,
  leaf: 1.8,
  spin: 3.2,
  belly: 0.9,
  roll: 1.6,
}

function smoothStep(u: number): number {
  const t = Math.max(0, Math.min(1, u))
  return t * t * (3 - 2 * t)
}

/** Hips Y scale for one jelly bounce. 1 is the bind shape. */
export function jellyScale(time: number): number {
  const u = Math.max(0, Math.min(1, time / DANCE_DURATION.jelly))
  if (u < 0.28) return 1 - (u / 0.28) * 0.38
  if (u < 0.55) return 0.62 + ((u - 0.28) / 0.27) * 0.66
  return 1.28 + ((u - 0.55) / 0.45) * (1 - 1.28)
}

/** Head yaw, radians. Three shakes, fading in and out. The crown turns with the face. */
function headYaw(time: number): number {
  const u = Math.max(0, Math.min(1, time / DANCE_DURATION.leaf))
  return Math.sin(u * Math.PI * 6) * 0.42 * Math.sin(u * Math.PI)
}

/** One plant on the left foot, then one on the right. `p` runs 0..1 across the pair. */
function footPlant(p: number): GesturePose {
  const left = p < 0.5
  const local = left ? p / 0.5 : (p - 0.5) / 0.5
  const swing = Math.sin(local * Math.PI)
  // Positive roll lifts the +X foot, so the left sole is the one on the ground.
  const side = left ? 1 : -1
  const lean = side * swing * 0.16
  const sway = side * swing * 0.12
  const step = swing * 0.06
  const free = left ? RIGHT_FOOT : LEFT_FOOT
  const planted = left ? LEFT_FOOT : RIGHT_FOOT
  return {
    bones: [
      { node: HIPS, q: mulQuat(axisAngle(0, 1, 0, sway), axisAngle(0, 0, 1, lean)), t: [side * swing * 0.02, 0, 0] },
      { node: free, q: axisAngle(1, 0, 0, -0.5 * swing), t: [0, step, 0.015 * swing] },
      { node: planted, q: IDENTITY, t: [0, -0.01 * swing, 0] },
    ],
    lift: 0,
    aim: STAND_AIM,
  }
}

export function dancePose(kind: DanceKind, time: number, spinDir = 1): GesturePose {
  const u = Math.max(0, time)
  if (kind === 'wobble') {
    const p = (u % DANCE_DURATION.wobble) / DANCE_DURATION.wobble
    return footPlant(p)
  }
  if (kind === 'leaf') {
    return {
      bones: [{ node: CHEST, q: axisAngle(0, 1, 0, headYaw(u)), t: ZERO }],
      lift: 0,
      aim: STAND_AIM,
    }
  }
  if (kind === 'spin') {
    const dir = spinDir < 0 ? -1 : 1
    const turn = dir * smoothStep(u / DANCE_DURATION.spin) * Math.PI * 2
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    // Hips orbit so the left sole stays put. The right foot lifts off that pivot.
    const ox = LEFT_FOOT_X * (1 - c)
    const oz = LEFT_FOOT_X * s
    const lift = Math.sin(Math.min(1, u / DANCE_DURATION.spin) * Math.PI)
    return {
      bones: [
        { node: HIPS, q: axisAngle(0, 1, 0, turn), t: [ox, 0, oz] },
        { node: RIGHT_FOOT, q: axisAngle(1, 0, 0, -0.45 * lift), t: [0, 0.055 * lift, 0.02 * lift] },
      ],
      lift: 0,
      aim: STAND_AIM,
    }
  }
  if (kind === 'belly') {
    const lean = Math.sin((u / 0.45) * Math.PI * 2) * 0.28
    return {
      bones: [{ node: HIPS, q: axisAngle(1, 0, 0, lean), t: ZERO }],
      lift: 0,
      aim: STAND_AIM,
    }
  }
  if (kind === 'roll') return footPlant(Math.max(0, Math.min(1, u / DANCE_DURATION.roll)))
  return { bones: [], lift: 0, aim: STAND_AIM }
}

/** Pitch onto the back, face up, arms and feet relaxed. */
export const LIE: GesturePose = {
  bones: [
    { node: HIPS, q: axisAngle(1, 0, 0, -1.55), t: [0, 0, 0.06] },
    { node: LEFT_ARM, q: FLOP, t: ZERO },
    { node: RIGHT_ARM, q: FLOP, t: ZERO },
    { node: LEFT_FOOT, q: FOOT_REST, t: ZERO },
    { node: RIGHT_FOOT, q: FOOT_REST, t: ZERO },
  ],
  lift: 0.191,
  aim: [0.005, 0.264, -0.466],
}
