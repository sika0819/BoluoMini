/**
 * Huodui from the island prefab. The root scale is already in the vertices.
 * One Y-axis billboard stands in for the NoiseFire card (local scale 3.3 × 4.35).
 */
import { FIRE_X, FIRE_Z, sampleHeight } from './campfire-height'
import { FLOATS, KIND_PROP, type MeshData } from './mesh'
import { HUODUI_COL, HUODUI_IDX, HUODUI_NRM, HUODUI_POS } from './huodui-data'

/** Campfire point light from campfire_pixelart_exploration.blend. */
export const CAMPFIRE_X = FIRE_X
export const CAMPFIRE_Z = FIRE_Z
/** Huodui ambience emitter: full volume inside 20m, silence at 36m, horizontal. */
export const FIRE_FULL = 20
export const FIRE_REACH = 36
/** Point light range on the prefab. */
export const FIRE_RANGE = 14

const SCALE = 0.5967
const FLAME_W = 3.3 * SCALE
const FLAME_H = 4.35 * SCALE
const CLEAR = 2.7
const BLOCK = 0.34
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

interface Spot {
  x: number
  z: number
  ground: number
  lift: number
  flameY: number
  lightY: number
}

let spot: Spot | null = null
let logsMesh: MeshData | null = null

function bytes(src: string): Uint8Array {
  const out: number[] = []
  let buf = 0
  let bits = 0
  for (let i = 0; i < src.length; i++) {
    const c = B64.indexOf(src[i])
    if (c < 0) continue
    buf = (buf << 6) | c
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 255)
    }
  }
  const u = new Uint8Array(out.length)
  u.set(out)
  return u
}

function f32(src: string): Float32Array {
  const u = bytes(src)
  return new Float32Array(u.buffer, u.byteOffset, (u.byteLength / 4) | 0)
}

function u16(src: string): Uint16Array {
  const u = bytes(src)
  return new Uint16Array(u.buffer, u.byteOffset, (u.byteLength / 2) | 0)
}

export function campfireSpot(): Spot {
  if (spot) return spot
  const pos = f32(HUODUI_POS)
  let minY = 0
  for (let i = 1; i < pos.length; i += 3) if (pos[i] < minY) minY = pos[i]
  const ground = sampleHeight(CAMPFIRE_X, CAMPFIRE_Z)
  const lift = -minY - 0.04
  spot = {
    x: CAMPFIRE_X,
    z: CAMPFIRE_Z,
    ground,
    lift,
    flameY: ground + lift + 0.75 * SCALE,
    lightY: ground + lift + 0.9 * SCALE,
  }
  return spot
}

export function campfireLight(): [number, number, number] {
  const s = campfireSpot()
  return [s.x, s.lightY, s.z]
}

/** Grass and flowers stay off the logs. */
export function campfireClear(x: number, z: number): boolean {
  return Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z) < CLEAR
}

/** Feet stop on the wood pile. */
export function campfireBlocks(x: number, z: number): boolean {
  return Math.hypot(x - CAMPFIRE_X, z - CAMPFIRE_Z) < BLOCK
}

export function campfireLogs(): MeshData {
  if (logsMesh) return logsMesh
  const s = campfireSpot()
  const pos = f32(HUODUI_POS)
  const nrm = f32(HUODUI_NRM)
  const col = f32(HUODUI_COL)
  const idx = u16(HUODUI_IDX)
  const count = (pos.length / 3) | 0
  const inter = new Float32Array(count * FLOATS)
  for (let i = 0; i < count; i++) {
    const o = i * FLOATS
    inter[o] = pos[i * 3] + s.x
    inter[o + 1] = pos[i * 3 + 1] + s.ground + s.lift
    inter[o + 2] = pos[i * 3 + 2] + s.z
    inter[o + 3] = nrm[i * 3]
    inter[o + 4] = nrm[i * 3 + 1]
    inter[o + 5] = nrm[i * 3 + 2]
    inter[o + 6] = col[i * 3]
    inter[o + 7] = col[i * 3 + 1]
    inter[o + 8] = col[i * 3 + 2]
    inter[o + 9] = KIND_PROP
    inter[o + 10] = 0
    inter[o + 11] = 0
  }
  logsMesh = {
    interleaved: inter,
    indices: new Uint16Array(idx),
    receiveShadow: true,
    doubleSided: true,
  }
  return logsMesh
}

/** Four corners, rewritten each frame so the card faces the camera around Y. */
export function campfireFlame(): MeshData {
  const inter = new Float32Array(4 * FLOATS)
  return {
    interleaved: inter,
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    receiveShadow: false,
    doubleSided: true,
    dynamic: true,
    flame: true,
  }
}

export function aimFlame(mesh: MeshData, eyeX: number, eyeZ: number): void {
  const s = campfireSpot()
  let fx = eyeX - s.x
  let fz = eyeZ - s.z
  const len = Math.hypot(fx, fz) || 1
  fx /= len
  fz /= len
  const rx = fz
  const rz = -fx
  const hw = FLAME_W * 0.5
  const hh = FLAME_H * 0.5
  const v = mesh.interleaved
  const corner: Array<[number, number, number, number]> = [
    [-hw, -hh, 0, 0],
    [hw, -hh, 1, 0],
    [hw, hh, 1, 1],
    [-hw, hh, 0, 1],
  ]
  for (let i = 0; i < 4; i++) {
    const [lx, ly, u, vv] = corner[i]
    const p = i * FLOATS
    v[p] = s.x + rx * lx
    v[p + 1] = s.flameY + ly
    v[p + 2] = s.z + rz * lx
    v[p + 3] = fx
    v[p + 4] = 0
    v[p + 5] = fz
    v[p + 6] = 1
    v[p + 7] = 1
    v[p + 8] = 1
    v[p + 9] = 0
    v[p + 10] = u
    v[p + 11] = vv
  }
}
