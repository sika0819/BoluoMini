/**
 * Sun and moon directions for the island.
 * +X east, -X west, +Z south, +Y up. Azimuth follows the usual south-zero,
 * positive-toward-west measure, then lands in that frame.
 * The lens looks down, so the sky on screen only reaches about 12° up.
 * Compass bearing stays real. Height above the horizon is folded into that band.
 */

export interface SkyBodies {
  /** True sun. Lights the ground. */
  sun: number[]
  /** Sun shifted into the visible sky. */
  skySun: number[]
  /** Moon shifted into the visible sky. */
  moon: number[]
  /** True moon height, the sine of elevation. Below 0 the disc fades. */
  moonEl: number
  /** True sun height, the sine of elevation. */
  sunEl: number
  /**
   * Sun projected on the true moon's disc. x is compass-right, y is toward zenith.
   * Length is the sine of the sun-moon separation.
   */
  moonLit: number[]
  /** dot(true moon, true sun). -1 full, 0 quarter, 1 new. */
  moonCos: number
}

const RAD = Math.PI / 180
const DAY = 86400000
const J1970 = 2440588
const J2000 = 2451545
const OBL = RAD * 23.4397
/** Lowest painted sun or moon that still sits clear of the horizon blend. */
const FLOOR = 4.2 * RAD
/** Highest the camera can show without clipping the disc. */
const TOP = 9.2 * RAD

function toDays(utcMs: number): number {
  return utcMs / DAY - 0.5 + J1970 - J2000
}

function sunEquatorial(days: number): { ra: number; dec: number } {
  const m = RAD * (357.5291 + 0.98560028 * days)
  const c = RAD * (1.9148 * Math.sin(m) + 0.02 * Math.sin(2 * m) + 0.0003 * Math.sin(3 * m))
  const lon = m + c + RAD * 102.9372 + Math.PI
  return {
    ra: Math.atan2(Math.sin(lon) * Math.cos(OBL), Math.cos(lon)),
    dec: Math.asin(Math.sin(OBL) * Math.sin(lon)),
  }
}

function moonEquatorial(days: number): { ra: number; dec: number } {
  const l = RAD * (218.316 + 13.176396 * days)
  const m = RAD * (134.963 + 13.064993 * days)
  const f = RAD * (93.272 + 13.229350 * days)
  const lon = l + RAD * 6.289 * Math.sin(m)
  const lat = RAD * 5.128 * Math.sin(f)
  const cosLat = Math.cos(lat)
  return {
    ra: Math.atan2(Math.sin(lon) * cosLat * Math.cos(OBL) - Math.sin(lat) * Math.sin(OBL), Math.cos(lon) * cosLat),
    dec: Math.asin(Math.sin(lat) * Math.cos(OBL) + cosLat * Math.sin(OBL) * Math.sin(lon)),
  }
}

function horizontal(utcMs: number, lat: number, lon: number, eq: { ra: number; dec: number }): { az: number; alt: number } {
  const days = toDays(utcMs)
  const lw = RAD * -lon
  const phi = RAD * lat
  const h = RAD * (280.16 + 360.9856235 * days) - lw - eq.ra
  const alt = Math.asin(Math.sin(phi) * Math.sin(eq.dec) + Math.cos(phi) * Math.cos(eq.dec) * Math.cos(h))
  const az = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(eq.dec) * Math.cos(phi))
  return { az, alt }
}

/** az is from south toward west. alt is elevation. */
function worldDir(az: number, alt: number): number[] {
  const cl = Math.cos(alt)
  return [-Math.sin(az) * cl, Math.sin(alt), Math.cos(az) * cl]
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function paintSkyDir(dir: number[]): number[] {
  const y = Math.max(-1, Math.min(1, dir[1]))
  const el = Math.asin(y)
  if (el <= 0) return [dir[0], dir[1], dir[2]]
  const t = Math.min(1, el / (Math.PI / 2))
  const lifted = FLOOR + (TOP - FLOOR) * Math.sin(t * Math.PI / 2)
  const pe = el + (lifted - el) * smooth(0, 2.5 * RAD, el)
  const horiz = Math.hypot(dir[0], dir[2])
  if (horiz < 1e-4) return [0, Math.sin(pe), Math.cos(pe)]
  const k = Math.cos(pe) / horiz
  return [dir[0] * k, Math.sin(pe), dir[2] * k]
}

export function sunAltitude(utcMs: number, lat: number, lon: number): number {
  return horizontal(utcMs, lat, lon, sunEquatorial(toDays(utcMs))).alt
}

/**
 * A local hour whose sun matches one period: morning low in the east,
 * noon at its highest, dusk low in the west, night with the sun down.
 * civilMs is local wall time packed as UTC. offsetMs is that packing minus real UTC.
 */
export function periodUtc(period: number, civilMs: number, offsetMs: number, lat: number, lon: number): number {
  const d = new Date(civilMs)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  const day = d.getUTCDate()
  const p = ((period % 4) + 4) % 4
  const midnight = Date.UTC(y, m, day)
  let bestUtc = midnight - offsetMs
  let best = 1e9
  for (let i = 0; i < 96; i++) {
    const hour = i / 4
    const utc = midnight + hour * 3600000 - offsetMs
    const el = sunAltitude(utc, lat, lon) / RAD
    let score: number
    if (p === 1) score = -el
    else if (p === 0) score = Math.abs(el - 11) + (hour >= 11 ? 30 : 0)
    else if (p === 2) score = Math.abs(el - 6) + (hour <= 13 ? 30 : 0)
    else score = (el > -4 ? 80 : 0) + Math.abs(hour - 21.5)
    if (score < best) {
      best = score
      bestUtc = utc
    }
  }
  return bestUtc
}

export function skyBodies(utcMs: number, lat: number, lon: number): SkyBodies {
  const days = toDays(utcMs)
  const sunH = horizontal(utcMs, lat, lon, sunEquatorial(days))
  const moonH = horizontal(utcMs, lat, lon, moonEquatorial(days))
  const sun = worldDir(sunH.az, sunH.alt)
  const moon = worldDir(moonH.az, moonH.alt)
  const moonCos = Math.max(-1, Math.min(1, sun[0] * moon[0] + sun[1] * moon[1] + sun[2] * moon[2]))
  return {
    sun,
    skySun: paintSkyDir(sun),
    moon: paintSkyDir(moon),
    moonEl: moon[1],
    sunEl: sun[1],
    moonLit: moonLit(moon, sun),
    moonCos,
  }
}

/** Compass-right, then toward zenith, in the moon's own sky. */
function moonLit(moon: number[], sun: number[]): number[] {
  let rightX = moon[2]
  let rightZ = -moon[0]
  const rl = Math.hypot(rightX, rightZ)
  if (rl < 1e-4) return [0, 0]
  rightX /= rl
  rightZ /= rl
  const upX = moon[1] * rightZ
  const upY = moon[2] * rightX - moon[0] * rightZ
  const upZ = -moon[1] * rightX
  return [
    sun[0] * rightX + sun[2] * rightZ,
    sun[0] * upX + sun[1] * upY + sun[2] * upZ,
  ]
}
