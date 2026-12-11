import type { Actor } from './skin'
import { FLOATS, KIND_BEAT, KIND_PROP, type MeshData } from '../scene/mesh'
import { OUTFITS } from '../game/outfits'

type RGB = [number, number, number]
type Pin = { x: number; y: number; z: number }

interface Stamp {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
  r: number
  g: number
  b: number
  joint: number
}

const HIPS = 1
const CHEST = 2
const ARM_L = 3
const ARM_R = 4
const FOOT_L = 5
const FOOT_R = 6

class Geo {
  readonly raw: Stamp[] = []
  readonly idx: number[] = []

  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, color: RGB, joint: number): number {
    this.raw.push({ x, y, z, nx, ny, nz, r: color[0], g: color[1], b: color[2], joint })
    return this.raw.length - 1
  }

  tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c)
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: RGB, joint: number): void {
    const x0 = cx - sx
    const x1 = cx + sx
    const y0 = cy - sy
    const y1 = cy + sy
    const z0 = cz - sz
    const z1 = cz + sz
    const face = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cxp: number, cyp: number, czp: number,
      dx: number, dy: number, dz: number,
      nx: number, ny: number, nz: number,
    ) => {
      const a = this.v(ax, ay, az, nx, ny, nz, color, joint)
      const b = this.v(bx, by, bz, nx, ny, nz, color, joint)
      const c = this.v(cxp, cyp, czp, nx, ny, nz, color, joint)
      const d = this.v(dx, dy, dz, nx, ny, nz, color, joint)
      this.quad(a, b, c, d)
    }
    face(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1)
    face(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1)
    face(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0)
    face(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0)
    face(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0)
    face(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0)
  }

  /** Partial tube around Z. Angle 0 faces +Y, which is the back. */
  tube(z0: number, z1: number, radius: number, a0: number, a1: number, segs: number, color: RGB, joint: number): void {
    const ring = (z: number) => {
      const ids: number[] = []
      for (let i = 0; i <= segs; i++) {
        const a = a0 + (a1 - a0) * (i / segs)
        const x = Math.sin(a) * radius
        const y = Math.cos(a) * radius
        ids.push(this.v(x, y, z, x / radius, y / radius, 0, color, joint))
      }
      return ids
    }
    const lo = ring(z0)
    const hi = ring(z1)
    for (let i = 0; i < segs; i++) this.quad(lo[i], lo[i + 1], hi[i + 1], hi[i])
  }

  cone(z0: number, z1: number, r0: number, r1: number, segs: number, color: RGB, joint: number, ox = 0, oy = 0): void {
    const ring = (z: number, radius: number) => {
      const ids: number[] = []
      for (let i = 0; i < segs; i++) {
        const a = Math.PI * 2 * (i / segs)
        const x = ox + Math.sin(a) * radius
        const y = oy + Math.cos(a) * radius
        const nx = Math.sin(a)
        const ny = Math.cos(a)
        ids.push(this.v(x, y, z, nx, ny, 0.35, color, joint))
      }
      return ids
    }
    const lo = ring(z0, r0)
    const hi = ring(z1, Math.max(r1, 0.012))
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs
      this.quad(lo[i], lo[j], hi[j], hi[i])
    }
  }

  disc(z: number, radius: number, segs: number, color: RGB, joint: number, ox = 0, oy = 0): void {
    const c = this.v(ox, oy, z, 0, 0, 1, color, joint)
    const rim: number[] = []
    for (let i = 0; i < segs; i++) {
      const a = Math.PI * 2 * (i / segs)
      rim.push(this.v(ox + Math.sin(a) * radius, oy + Math.cos(a) * radius, z, 0, 0, 1, color, joint))
    }
    for (let i = 0; i < segs; i++) this.tri(c, rim[i], rim[(i + 1) % segs])
  }
}

/** Thick panel. Offset is the depth of the cloth, so the piece is not a paper fin. */
function cloth(geo: Geo, pts: [number, number, number][], ox: number, oy: number, oz: number, color: RGB, joint: number): void {
  const front = pts.map((p) => geo.v(p[0], p[1], p[2], 0, -1, 0, color, joint))
  const back = pts.map((p) => geo.v(p[0] + ox, p[1] + oy, p[2] + oz, 0, 1, 0, color, joint))
  geo.quad(front[0], front[1], front[2], front[3])
  geo.quad(back[0], back[3], back[2], back[1])
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    geo.quad(front[i], back[i], back[j], front[j])
  }
}

/**
 * Open coat hugging the rind. Front is angle π. The gap stays over the face;
 * lapels fold forward from that edge. Collar stops under the eyes.
 */
function coat(geo: Geo, color: RGB, shade: RGB): void {
  const bands = [
    { z: 0.26, r: 0.37 },
    { z: 0.34, r: 0.365 },
    { z: 0.42, r: 0.375 },
    { z: 0.5, r: 0.395 },
    { z: 0.56, r: 0.385 },
  ]
  const gap = 0.46
  const segs = 7
  const span = 2.5 - gap
  const side = (sign: number) => {
    const rings = bands.map((band, bi) => {
      const ids: number[] = []
      for (let i = 0; i <= segs; i++) {
        const fa = sign * (gap + span * (i / segs))
        const a = Math.PI + fa
        const nx = Math.sin(a)
        const ny = Math.cos(a)
        const tint = (i + bi) % 2 === 0 ? color : shade
        ids.push(geo.v(nx * band.r, ny * band.r, band.z, nx, ny, 0, tint, HIPS))
      }
      return ids
    })
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < segs; i++) {
        geo.quad(rings[k][i], rings[k][i + 1], rings[k + 1][i + 1], rings[k + 1][i])
      }
    }
    const edge = (i: number) => {
      const fa = sign * gap
      const a = Math.PI + fa
      const flare = [0.035, 0.055, 0.07, 0.045][i]
      const fwd = [0.045, 0.065, 0.055, 0.03][i]
      const band = bands[i]
      const x = Math.sin(a) * band.r
      const y = Math.cos(a) * band.r
      return geo.v(x + Math.sign(x) * flare, y - fwd, band.z, 0, -1, 0, shade, HIPS)
    }
    for (let i = 0; i < 4; i++) {
      geo.quad(rings[i][0], rings[i + 1][0], edge(i + 1), edge(i))
    }
    const collar = bands.map(() => 0)
    for (let i = 0; i <= segs; i++) {
      const fa = sign * (gap + 0.15 + (span - 0.15) * (i / segs))
      const a = Math.PI + fa
      const nx = Math.sin(a)
      const ny = Math.cos(a)
      const r = 0.4
      collar[i] = geo.v(nx * r, ny * r, 0.6, nx, ny, 0.4, color, HIPS)
    }
    for (let i = 0; i < segs; i++) {
      geo.quad(rings[rings.length - 1][i], rings[rings.length - 1][i + 1], collar[i + 1], collar[i])
    }
  }
  side(1)
  side(-1)
}

/** Closed sleeve on the arm bone. Cuff flares, hand stays past it. */
function sleeve(geo: Geo, sign: number, joint: number, color: RGB, shade: RGB): void {
  const cy = -0.04
  const cz = 0.48
  const xs = [0.3, 0.38, 0.46, 0.52].map((v) => v * sign)
  const rs = [0.1, 0.135, 0.115, 0.095]
  const segs = 6
  const rings = xs.map((x, band) => {
    const ids: number[] = []
    for (let i = 0; i < segs; i++) {
      const a = (Math.PI * 2 * i) / segs
      const ny = Math.sin(a)
      const nz = Math.cos(a)
      const tint = i % 2 === 0 ? color : shade
      ids.push(geo.v(x, cy + ny * rs[band], cz + nz * rs[band], 0, ny, nz, tint, joint))
    }
    return ids
  })
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs
      geo.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i])
    }
  }
  const cap = (ring: number[], x: number, inward: number) => {
    const c = geo.v(x, cy, cz, sign * inward, 0, 0, shade, joint)
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs
      if (inward > 0) geo.tri(c, ring[i], ring[j])
      else geo.tri(c, ring[j], ring[i])
    }
  }
  cap(rings[0], xs[0], -1)
  const lip = xs[xs.length - 1]
  const cuff = rs[rs.length - 1]
  const rim: number[] = []
  for (let i = 0; i < segs; i++) {
    const a = (Math.PI * 2 * i) / segs
    const ny = Math.sin(a)
    const nz = Math.cos(a)
    rim.push(geo.v(lip, cy + ny * (cuff + 0.028), cz + nz * (cuff + 0.028), sign, ny, nz, shade, joint))
  }
  const end = rings[rings.length - 1]
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % segs
    geo.quad(end[i], end[j], rim[j], rim[i])
  }
}

/** Two chunky loops, a knot, and two forked tails. Matches the bow three-view. */
function bow(geo: Geo, x: number, y: number, z: number, color: RGB, joint: number): void {
  const deep: RGB = [color[0] * 0.78, color[1] * 0.62, color[2] * 0.7]
  const wing = (sign: number) => {
    const s = sign
    cloth(geo, [
      [x + s * 0.1, y, z + 0.02],
      [x + s * 0.02, y, z + 0.062],
      [x + s * 0.006, y, z - 0.004],
      [x + s * 0.028, y, z - 0.04],
    ], 0, 0.032, 0, color, joint)
    cloth(geo, [
      [x + s * 0.072, y - 0.012, z + 0.012],
      [x + s * 0.022, y - 0.012, z + 0.04],
      [x + s * 0.014, y - 0.012, z - 0.002],
      [x + s * 0.03, y - 0.012, z - 0.022],
    ], 0, 0.016, 0, deep, joint)
  }
  wing(-1)
  wing(1)
  geo.box(x, y + 0.012, z + 0.006, 0.02, 0.016, 0.026, deep, joint)
  const ribbon = (ox: number, drop: number) => {
    const w = 0.024
    const z0 = z - 0.02
    const z1 = z - drop
    const yf = y - 0.012
    const yb = y + 0.012
    const face = (yy: number, ny: number) => {
      const topL = geo.v(x + ox - w, yy, z0, 0, ny, 0, color, joint)
      const topR = geo.v(x + ox + w, yy, z0, 0, ny, 0, color, joint)
      const tipL = geo.v(x + ox - w * 0.85, yy, z1, 0, ny, 0, color, joint)
      const tipR = geo.v(x + ox + w * 0.85, yy, z1, 0, ny, 0, color, joint)
      const notch = geo.v(x + ox, yy, z1 + 0.03, 0, ny, 0, deep, joint)
      if (ny < 0) {
        geo.tri(topL, tipL, notch)
        geo.tri(topL, notch, topR)
        geo.tri(topR, notch, tipR)
      } else {
        geo.tri(topL, notch, tipL)
        geo.tri(topL, topR, notch)
        geo.tri(topR, tipR, notch)
      }
    }
    face(yf, -1)
    face(yb, 1)
    const edge = (xa: number, za: number, xb: number, zb: number) => {
      const a = geo.v(xa, yf, za, 1, 0, 0, color, joint)
      const b = geo.v(xb, yf, zb, 1, 0, 0, color, joint)
      const c = geo.v(xb, yb, zb, 1, 0, 0, color, joint)
      const d = geo.v(xa, yb, za, 1, 0, 0, color, joint)
      geo.quad(a, b, c, d)
    }
    edge(x + ox - w, z0, x + ox - w * 0.85, z1)
    edge(x + ox + w, z0, x + ox + w * 0.85, z1)
    edge(x + ox - w * 0.85, z1, x + ox, z1 + 0.03)
    edge(x + ox, z1 + 0.03, x + ox + w * 0.85, z1)
  }
  ribbon(-0.028, 0.16)
  ribbon(0.032, 0.21)
}

/** One sneaker from the three-view: sole, white upper, pink toe, heel tab, three laces. */
function sneaker(geo: Geo, side: number, joint: number): void {
  const pink: RGB = [0.96, 0.58, 0.66]
  const white: RGB = [0.98, 0.96, 0.93]
  const sole: RGB = [0.93, 0.9, 0.86]
  const cx = side * 0.128
  const stations: { y: number; hw: number; z0: number; z1: number; color: RGB }[] = [
    { y: -0.22, hw: 0.05, z0: 0.012, z1: 0.04, color: pink },
    { y: -0.14, hw: 0.082, z0: 0.004, z1: 0.068, color: pink },
    { y: -0.04, hw: 0.098, z0: 0, z1: 0.1, color: white },
    { y: 0.05, hw: 0.09, z0: 0, z1: 0.092, color: white },
    { y: 0.13, hw: 0.062, z0: 0.01, z1: 0.07, color: pink },
  ]
  const segs = 6
  const rings = stations.map((st) => {
    const ids: number[] = []
    for (let i = 0; i < segs; i++) {
      const ang = (Math.PI * 2 * i) / segs - Math.PI / 2
      const sx = Math.sin(ang)
      const up = Math.cos(ang)
      const zz = up > 0 ? st.z0 + (st.z1 - st.z0) * up : st.z0
      const wide = up > 0 ? 0.82 : 1
      ids.push(geo.v(cx + sx * st.hw * wide, st.y, zz, sx, 0, up, st.color, joint))
    }
    return ids
  })
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs
      geo.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i])
    }
  }
  const end = (ring: number[], y: number, color: RGB, dir: number) => {
    const c = geo.v(cx, y, 0.03, 0, dir, 0, color, joint)
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs
      if (dir < 0) geo.tri(c, ring[i], ring[j])
      else geo.tri(c, ring[j], ring[i])
    }
  }
  end(rings[0], stations[0].y, pink, -1)
  end(rings[rings.length - 1], stations[stations.length - 1].y, pink, 1)
  geo.box(cx, -0.04, 0.012, 0.108, 0.175, 0.012, sole, joint)
  geo.box(cx, -0.1, 0.078, 0.05, 0.012, 0.007, pink, joint)
  geo.box(cx, -0.05, 0.092, 0.046, 0.012, 0.007, pink, joint)
  geo.box(cx, 0.0, 0.086, 0.042, 0.012, 0.007, pink, joint)
  geo.box(cx, 0.05, 0.078, 0.038, 0.012, 0.007, pink, joint)
}

function shoes(geo: Geo, footL: Pin, footR: Pin, color: RGB, sole: RGB): void {
  const one = (pin: Pin, joint: number) => {
    geo.box(pin.x, pin.y - 0.02, pin.z - 0.01, 0.07, 0.09, 0.035, color, joint)
    geo.box(pin.x, pin.y - 0.07, pin.z - 0.04, 0.055, 0.04, 0.012, sole, joint)
  }
  one(footL, FOOT_L)
  one(footR, FOOT_R)
}

function bell(geo: Geo, x: number, y: number, z: number, joint: number): void {
  geo.cone(z - 0.04, z, 0.028, 0.008, 6, [0.95, 0.78, 0.22], joint, x, y)
}

function star(geo: Geo, x: number, y: number, z: number, color: RGB, joint: number): void {
  geo.box(x, y, z, 0.028, 0.008, 0.008, color, joint)
  geo.box(x, y, z, 0.008, 0.008, 0.028, color, joint)
}

function snowflake(geo: Geo, x: number, y: number, z: number, joint: number): void {
  const white: RGB = [0.95, 0.97, 1]
  geo.box(x, y, z, 0.04, 0.006, 0.006, white, joint)
  geo.box(x, y, z, 0.006, 0.006, 0.04, white, joint)
  geo.box(x, y, z, 0.028, 0.006, 0.028, white, joint)
}

function bee(geo: Geo, x: number, y: number, z: number, joint: number): void {
  geo.box(x, y, z, 0.028, 0.016, 0.016, [0.95, 0.78, 0.12], joint)
  geo.box(x, y, z, 0.008, 0.018, 0.018, [0.15, 0.12, 0.08], joint)
  geo.box(x, y - 0.02, z + 0.02, 0.022, 0.004, 0.012, [0.9, 0.95, 1], joint)
}

function lantern(geo: Geo, hand: Pin): void {
  // The short jacket wraps the arm, so the lantern hangs forward of the right hand.
  const x = hand.x + 0.1
  const y = Math.min(hand.y, -0.05) - 0.2
  const z = hand.z - 0.04
  geo.box(x, y, z, 0.055, 0.055, 0.075, [0.86, 0.12, 0.14], ARM_R)
  geo.box(x, y, z, 0.028, 0.028, 0.042, [1, 0.86, 0.4], ARM_R)
  geo.box(x, y, z + 0.09, 0.062, 0.062, 0.014, [0.92, 0.72, 0.22], ARM_R)
  geo.box(x, y, z + 0.125, 0.014, 0.014, 0.026, [0.55, 0.12, 0.1], ARM_R)
}

function build(id: string, footL: Pin, footR: Pin, hand: Pin): Geo {
  const geo = new Geo()
  const pink: RGB = [0.96, 0.55, 0.68]
  const red: RGB = [0.82, 0.16, 0.2]
  const green: RGB = [0.25, 0.62, 0.28]
  const night: RGB = [0.16, 0.18, 0.42]
  const gold: RGB = [0.93, 0.72, 0.28]
  const white: RGB = [0.96, 0.96, 0.94]
  const moss: RGB = [0.35, 0.55, 0.32]
  if (id === 'leaf') {
    const cream: RGB = [0.98, 0.93, 0.82]
    const fold: RGB = [0.93, 0.86, 0.74]
    coat(geo, cream, fold)
    sleeve(geo, -1, ARM_L, cream, fold)
    sleeve(geo, 1, ARM_R, cream, fold)
    bow(geo, 0.12, -0.18, 0.9, pink, CHEST)
    sneaker(geo, -1, FOOT_L)
    sneaker(geo, 1, FOOT_R)
  } else if (id === 'berry') {
    geo.tube(0.32, 0.74, 0.4, -2.4, 2.4, 14, [0.9, 0.28, 0.34], CHEST)
    geo.tube(0.7, 0.78, 0.4, -2.4, 2.4, 14, white, CHEST)
    geo.cone(0.9, 1.12, 0.2, 0.04, 8, red, CHEST)
    geo.disc(0.9, 0.22, 8, red, CHEST)
    geo.box(-0.06, -0.02, 1.08, 0.04, 0.012, 0.02, green, CHEST)
    geo.box(0.05, 0.02, 1.1, 0.035, 0.012, 0.018, green, CHEST)
    shoes(geo, footL, footR, red, white)
  } else if (id === 'star') {
    geo.tube(0.22, 0.78, 0.41, -2.6, 2.6, 14, night, CHEST)
    geo.cone(0.88, 1.2, 0.16, 0.02, 8, night, CHEST, 0.02, 0.04)
    geo.box(0.02, 0.04, 1.22, 0.028, 0.028, 0.028, white, CHEST)
    star(geo, -0.16, -0.28, 0.55, gold, CHEST)
    star(geo, 0.18, -0.22, 0.4, white, CHEST)
    star(geo, 0.02, 0.32, 0.62, gold, CHEST)
  } else if (id === 'walk') {
    geo.tube(0.42, 0.82, 0.43, -2.2, 2.2, 12, moss, CHEST)
    geo.cone(0.9, 1.02, 0.18, 0.16, 8, [0.55, 0.36, 0.22], CHEST)
    geo.disc(0.9, 0.28, 10, [0.55, 0.36, 0.22], CHEST)
    shoes(geo, footL, footR, [0.82, 0.62, 0.38], white)
  } else if (id === 'xmas') {
    geo.tube(0.3, 0.76, 0.4, -2.4, 2.4, 14, red, CHEST)
    geo.tube(0.48, 0.56, 0.405, -2.4, 2.4, 14, green, CHEST)
    geo.tube(0.7, 0.78, 0.4, -2.4, 2.4, 14, white, CHEST)
    geo.cone(0.88, 1.22, 0.2, 0.02, 8, red, CHEST)
    geo.disc(0.88, 0.24, 8, white, CHEST)
    geo.box(0, 0, 1.24, 0.03, 0.03, 0.03, white, CHEST)
    bell(geo, 0, -0.36, 0.7, CHEST)
  } else if (id === 'year') {
    geo.tube(0.28, 0.78, 0.4, -2.4, 2.4, 14, red, CHEST)
    geo.tube(0.72, 0.8, 0.4, -2.4, 2.4, 14, gold, CHEST)
    geo.cone(0.9, 1.05, 0.16, 0.1, 8, red, CHEST)
    geo.box(0.1, 0.02, 1.02, 0.012, 0.008, 0.05, gold, CHEST)
    lantern(geo, hand)
  } else if (id === 'moon') {
    geo.tube(0.34, 0.86, 0.44, -2.15, 2.15, 12, [0.9, 0.92, 0.98], CHEST)
    geo.tube(0.3, 0.38, 0.44, -2.15, 2.15, 12, [0.72, 0.76, 0.9], CHEST)
    geo.cone(0.9, 1.08, 0.14, 0.05, 8, [0.86, 0.88, 0.96], CHEST)
    geo.box(0.1, -0.02, 1.02, 0.04, 0.012, 0.012, gold, CHEST)
    geo.box(0.06, -0.02, 1.0, 0.012, 0.012, 0.028, gold, CHEST)
  } else if (id === 'rain') {
    geo.tube(0.36, 0.8, 0.42, -2.5, 2.5, 12, [0.35, 0.62, 0.72], CHEST)
    geo.cone(0.92, 1.08, 0.26, 0.05, 8, [0.86, 0.28, 0.32], CHEST)
    geo.disc(0.92, 0.3, 10, [0.95, 0.92, 0.86], CHEST)
    geo.box(0.16, -0.3, 0.5, 0.012, 0.012, 0.028, [0.7, 0.88, 1], CHEST)
    geo.box(-0.14, -0.26, 0.42, 0.01, 0.01, 0.022, [0.7, 0.88, 1], CHEST)
  } else if (id === 'honey') {
    geo.box(0, -0.34, 0.36, 0.16, 0.02, 0.14, [0.95, 0.78, 0.22], CHEST)
    geo.box(0, -0.34, 0.52, 0.05, 0.02, 0.03, [0.95, 0.78, 0.22], CHEST)
    geo.cone(0.9, 1.08, 0.16, 0.14, 8, [0.98, 0.86, 0.4], CHEST)
    geo.disc(0.9, 0.2, 8, [0.98, 0.86, 0.4], CHEST)
    bee(geo, 0.14, -0.02, 1.02, CHEST)
  } else if (id === 'snow') {
    geo.cone(0.86, 1.12, 0.18, 0.04, 8, [0.55, 0.7, 0.86], CHEST)
    geo.disc(0.86, 0.22, 8, [0.9, 0.94, 1], CHEST)
    geo.box(0, 0, 1.14, 0.03, 0.03, 0.03, white, CHEST)
    geo.tube(0.66, 0.78, 0.4, -1.2, 1.2, 8, [0.72, 0.82, 0.92], CHEST)
    geo.box(0.12, 0.08, 0.48, 0.04, 0.02, 0.2, [0.72, 0.82, 0.92], CHEST)
    snowflake(geo, -0.18, -0.2, 0.7, CHEST)
    snowflake(geo, 0.2, 0.16, 0.58, CHEST)
  }
  return geo
}

function meshOf(geo: Geo): MeshData {
  const interleaved = new Float32Array(geo.raw.length * FLOATS)
  for (let i = 0; i < geo.raw.length; i++) {
    const s = geo.raw[i]
    const o = i * FLOATS
    interleaved[o + 6] = s.r
    interleaved[o + 7] = s.g
    interleaved[o + 8] = s.b
    interleaved[o + 9] = KIND_PROP
  }
  return {
    interleaved,
    indices: Uint16Array.from(geo.idx),
    receiveShadow: false,
    doubleSided: true,
    dynamic: true,
  }
}

const SPARK_N = 18

export class Wardrobe {
  private readonly stamps = new Map<string, Stamp[]>()
  private readonly meshes = new Map<string, MeshData>()
  private readonly sparks: MeshData
  private readonly sparkGeo: Stamp[]
  private readonly phase: Float32Array

  constructor(actor: Actor) {
    const { footL, footR, handR } = actor.pins
    for (const outfit of OUTFITS) {
      const geo = build(outfit.id, footL, footR, handR)
      if (geo.raw.length === 0 || geo.idx.length < 3) continue
      this.stamps.set(outfit.id, geo.raw)
      this.meshes.set(outfit.id, meshOf(geo))
    }
    const sparks = new Geo()
    for (let i = 0; i < SPARK_N; i++) sparks.box(0, 0, 0, 0.018, 0.018, 0.018, [1, 1, 1], CHEST)
    this.sparkGeo = sparks.raw
    this.sparks = meshOf(sparks)
    for (let i = 0; i < this.sparks.interleaved.length; i += FLOATS) this.sparks.interleaved[i + 9] = KIND_BEAT
    this.phase = new Float32Array(SPARK_N)
    for (let i = 0; i < SPARK_N; i++) this.phase[i] = i / SPARK_N
  }

  mesh(id: string): MeshData | null {
    return this.meshes.get(id) ?? null
  }

  pose(id: string, actor: Actor): void {
    const stamps = this.stamps.get(id)
    const mesh = this.meshes.get(id)
    if (!stamps || !mesh) return
    const dst = mesh.interleaved
    for (let i = 0; i < stamps.length; i++) {
      const s = stamps[i]
      const p = actor.poseBind(s.joint, s.x, s.y, s.z)
      const n = actor.poseDir(s.joint, s.nx, s.ny, s.nz)
      const len = Math.hypot(n.x, n.y, n.z) || 1
      const o = i * FLOATS
      dst[o] = p.x
      dst[o + 1] = p.y
      dst[o + 2] = p.z
      dst[o + 3] = n.x / len
      dst[o + 4] = n.y / len
      dst[o + 5] = n.z / len
    }
  }

  /** Rising specks while a dance is on. Null when the body is still. */
  sparkle(actor: Actor, time: number, color: RGB): MeshData | null {
    const dance = actor.danceAmount()
    if (dance < 0.08) return null
    const dst = this.sparks.interleaved
    const vertsPer = this.sparkGeo.length / SPARK_N
    for (let i = 0; i < SPARK_N; i++) {
      const u = (this.phase[i] + time * 0.35) % 1
      const ang = this.phase[i] * Math.PI * 2
      const rad = 0.36 + (i % 3) * 0.08
      const bind = actor.poseBind(CHEST, Math.sin(ang) * rad, Math.cos(ang) * rad, 0.25 + u * 0.7)
      bind.y += u * 0.15
      const base = i * vertsPer
      const origin = this.sparkGeo[base]
      for (let v = 0; v < vertsPer; v++) {
        const s = this.sparkGeo[base + v]
        const o = (base + v) * FLOATS
        dst[o] = bind.x + (s.x - origin.x)
        dst[o + 1] = bind.y + (s.y - origin.y)
        dst[o + 2] = bind.z + (s.z - origin.z)
        dst[o + 6] = color[0]
        dst[o + 7] = color[1]
        dst[o + 8] = color[2]
      }
    }
    return this.sparks
  }
}
