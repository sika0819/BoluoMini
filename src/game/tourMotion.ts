import { DANCE_DURATION, type DanceKind } from '../actor/gesture'
import charts from './motion-charts.json'

type Gait = 'w' | 'r' | 'j'
type Cue = [number, Gait, number]
type DanceCue = [number, DanceKind, number]

interface ChartFile {
  [name: string]: {
    bpm: number
    /** Seconds from one Beat This! beat to the next. */
    beat?: number
    /** Beat 1 of each bar, in file seconds. */
    downbeats?: number[]
    /** Percussion hits, in file seconds. These outrank the bar when a hop lands. */
    accents?: number[]
    cues: Cue[]
    dances?: DanceCue[]
  }
}

const book = charts as unknown as ChartFile
/** Stroll and hop sized for the campfire grass, not the old 248 m meadow. */
export const TOUR_WALK = 0.75
const WALK_MPS = TOUR_WALK
const RUN_MPS = 1.2
const JUMP_NEAR = 0.42
const JUMP_FAR = 0.6
const RING_LEAD = 0.32
/** Full width of one heading nudge, so each step is ±8°. */
const TURN = 16 * Math.PI / 180
const ARRIVE = 0.2
const TURN_GAP = 4
const WALK_LEG = 1.05
const RUN_LEG = 1.4
const WALK_SPREAD = 12 * Math.PI / 180
const JUMP_SPREAD = 20 * Math.PI / 180
const YAW_TC = 0.55
/** Beats in one bar. The hop always lands on beat 1. */
const BARS = 4
/**
 * Slow songs (a bar of about 3s or more) hop every bar.
 * Faster songs stack whole bars so the gap stays near that, and a walk or a dance still fits.
 */
const SLOW_BAR = 3
const MID_BAR = 1.95

const RANK: Record<DanceKind, number> = {
  jelly: 2,
  spin: 3,
  wobble: 4,
  leaf: 5,
  belly: 6,
  roll: 7,
}

export type { DanceKind }

export interface TourBody {
  x: number
  z: number
  yaw: number
}

export interface PilotFrame {
  walking: boolean
  running: boolean
  hop: { x: number; z: number; dur: number; landAt: number } | null
  ring: { x: number; z: number } | null
  dance: DanceKind | null
}

const IDLE: PilotFrame = { walking: false, running: false, hop: null, ring: null, dance: null }

interface Playing {
  kind: DanceKind
  start: number
  end: number
  originX: number
  originZ: number
}

function wrap(rad: number): number {
  const t = Math.PI * 2
  let d = (rad + Math.PI) % t
  if (d < 0) d += t
  return d - Math.PI
}

function damp(current: number, target: number, dt: number, tc: number): number {
  return current + wrap(target - current) * (1 - Math.exp(-dt / tc))
}

function unit(t: number): number {
  const s = Math.sin(t * 12.9898) * 43758.5453
  return s - Math.floor(s)
}

export class TourPilot {
  private name = ''
  private heading = 0
  private goal: { x: number; z: number } | null = null
  private sinceTurn = 0
  private jumpKey = -1
  private landing: { x: number; z: number } | null = null
  private hoppedKey = -1
  private played = new Set<number>()
  private playing: Playing | null = null
  private queued: { index: number; kind: DanceKind; at: number } | null = null
  /** Seconds from one audio beat to the next. 0 until the chart is read. */
  private pulseBeat = 0
  /** File time of the first downbeat. */
  private pulsePhase = 0
  /** Beat 1 of each bar, straight from the chart. */
  private downMarks: number[] = []
  /** Landings: every bar on a slow song, every second or third bar when the bar is short. */
  private landMarks: number[] = []
  /** Percussion hits from the chart. */
  private accentMarks: number[] = []
  /** A landing came due during a dance. Jump the next accent, or the next beat if there is none. */
  private hopOwed = false
  /** Grid slot already landed, so a snapped accent does not leave a second hop on the empty beat. */
  private spentSlot = -1
  /** File time of the landing already committed. The next hop waits out most of a bar. */
  private lastLandAt = -99

  reset(name: string, yaw: number): void {
    this.name = name
    this.heading = yaw
    this.goal = null
    this.sinceTurn = 0
    this.jumpKey = -1
    this.landing = null
    this.hoppedKey = -1
    this.played.clear()
    this.playing = null
    this.queued = null
    this.pulseBeat = 0
    this.pulsePhase = 0
    this.downMarks = []
    this.landMarks = []
    this.accentMarks = []
    this.hopOwed = false
    this.spentSlot = -1
    this.lastLandAt = -99
  }

  /**
   * Follow the chart for this song time.
   * A held stick or a hop already in the air leaves the body where it is.
   */
  step(
    song: number,
    body: TourBody,
    dt: number,
    stick: boolean,
    airborne: boolean,
    slide: (x: number, z: number, nx: number, nz: number) => { x: number; z: number },
    can: (x: number, z: number) => boolean,
  ): PilotFrame {
    if (stick || airborne) {
      this.playing = null
      return IDLE
    }
    this.sinceTurn += dt
    const cues = book[this.name]?.cues ?? [[0, 'w', 9999] as Cue]
    let index = 0
    for (let i = 0; i < cues.length; i++) {
      if (cues[i][0] <= song + 1e-3) index = i
      else break
    }
    const cue = cues[index]
    if (this.playing && song >= this.playing.end) this.playing = null
    const air = this.hopAir()
    const down = this.nextLanding(song)
    const leaveAt = down.at - air
    const inWindow = song >= leaveAt - RING_LEAD && song < down.at + 1e-3
    if (this.playing) {
      if (inWindow && this.playing.end > leaveAt) this.hopOwed = true
      this.syncDance(song, body)
      if (this.playing && song < this.playing.end) return this.actDance(song, body, dt, slide)
      this.playing = null
    }
    if (inWindow) {
      this.playing = null
      this.skipRolls(song)
      if (song < leaveAt) return this.telegraph(down.key, down.at, body, dt, can)
      this.hopOwed = false
      this.spentSlot = Math.max(this.spentSlot, down.slot)
      this.lastLandAt = down.at
      if (this.hoppedKey !== down.key) return this.takeoff(down.key, down.at, song, body, can)
      return IDLE
    }
    if (this.hopOwed) {
      const run = cue[1] === 'r' && song <= cue[0] + cue[2] + 1e-3
      this.stroll(body, dt, run ? RUN_MPS : WALK_MPS, slide, can)
      return { walking: true, running: run, hop: null, ring: null, dance: null }
    }
    this.syncDance(song, body)
    if (this.playing) return this.actDance(song, body, dt, slide)
    const run = cue[1] === 'r' && song <= cue[0] + cue[2] + 1e-3
    this.stroll(body, dt, run ? RUN_MPS : WALK_MPS, slide, can)
    return { walking: true, running: run, hop: null, ring: null, dance: null }
  }

  private telegraph(key: number, at: number, body: TourBody, dt: number, can: (x: number, z: number) => boolean): PilotFrame {
    this.prepare(key, at, body, can)
    if (!this.landing) return IDLE
    const face = Math.atan2(this.landing.x - body.x, this.landing.z - body.z)
    body.yaw = damp(body.yaw, face, dt, YAW_TC)
    this.heading = body.yaw
    return { walking: false, running: false, hop: null, ring: this.landing, dance: null }
  }

  private takeoff(key: number, at: number, song: number, body: TourBody, can: (x: number, z: number) => boolean): PilotFrame {
    this.prepare(key, at, body, can)
    if (!this.landing) {
      this.hoppedKey = key
      return IDLE
    }
    this.hoppedKey = key
    const dur = Math.max(0.2, at - song)
    return { walking: false, running: false, hop: { x: this.landing.x, z: this.landing.z, dur, landAt: at }, ring: this.landing, dance: null }
  }

  private prepare(key: number, at: number, body: TourBody, can: (x: number, z: number) => boolean): void {
    if (this.jumpKey === key && this.landing) return
    this.jumpKey = key
    const dist = JUMP_NEAR + unit(at) * (JUMP_FAR - JUMP_NEAR)
    this.landing = this.seek(body.x, body.z, this.heading, dist, can, JUMP_SPREAD)
    if (!this.landing) return
    this.heading = Math.atan2(this.landing.x - body.x, this.landing.z - body.z)
  }

  private stroll(
    body: TourBody,
    dt: number,
    speed: number,
    slide: (x: number, z: number, nx: number, nz: number) => { x: number; z: number },
    can: (x: number, z: number) => boolean,
  ): void {
    const leg = speed > 2 ? RUN_LEG : WALK_LEG
    if (!this.goal) this.goal = this.seek(body.x, body.z, this.heading, leg, can, WALK_SPREAD)
    if (!this.goal) return
    let dx = this.goal.x - body.x
    let dz = this.goal.z - body.z
    let dist = Math.hypot(dx, dz)
    if (dist < ARRIVE) {
      if (this.sinceTurn >= TURN_GAP) {
        this.heading = wrap(this.heading + (unit(body.x + body.z) - 0.5) * TURN)
        this.sinceTurn = 0
      }
      this.goal = this.seek(body.x, body.z, this.heading, leg, can, WALK_SPREAD)
      if (!this.goal) return
      dx = this.goal.x - body.x
      dz = this.goal.z - body.z
      dist = Math.hypot(dx, dz)
      if (dist < 1e-4) return
    }
    const face = Math.atan2(dx, dz)
    body.yaw = damp(body.yaw, face, dt, YAW_TC)
    const step = Math.min(dist, speed * dt)
    const next = slide(body.x, body.z, body.x + (dx / dist) * step, body.z + (dz / dist) * step)
    if (Math.hypot(next.x - body.x, next.z - body.z) < step * 0.25) this.goal = null
    body.x = next.x
    body.z = next.z
  }

  private seek(
    x: number,
    z: number,
    heading: number,
    dist: number,
    can: (x: number, z: number) => boolean,
    spread: number,
  ): { x: number; z: number } | null {
    let best: { x: number; z: number; score: number } | null = null
    const consider = (extra: number, scale: number, bias: number): void => {
      const h = wrap(heading + extra)
      const d = dist * scale
      const px = x + Math.sin(h) * d
      const pz = z + Math.cos(h) * d
      if (!can(px, pz) || !this.pathClear(x, z, px, pz, can)) return
      const beyond = can(px + Math.sin(h) * 0.32, pz + Math.cos(h) * 0.32)
      const score = bias + (beyond ? 0 : 3) + Math.abs(extra)
      if (!best || score < best.score) best = { x: px, z: pz, score }
    }
    const extras = [0, spread * 0.5, -spread * 0.5, spread, -spread]
    for (const scale of [1, 0.7, 0.45]) extras.forEach((extra, i) => consider(extra, scale, i * 0.01))
    const ahead = best as { x: number; z: number; score: number } | null
    if (ahead && ahead.score < 3) return { x: ahead.x, z: ahead.z }
    for (let i = 1; i <= 6; i++) {
      const extra = (i * Math.PI) / 6
      consider(extra, 0.7, 1)
      consider(-extra, 0.7, 1)
    }
    const picked = best as { x: number; z: number; score: number } | null
    return picked ? { x: picked.x, z: picked.z } : null
  }

  /** A hop lands on grass. The straight path must stay off the stones too. */
  private pathClear(
    x: number,
    z: number,
    px: number,
    pz: number,
    can: (x: number, z: number) => boolean,
  ): boolean {
    for (let i = 1; i <= 3; i++) {
      const t = i / 3
      if (!can(x + (px - x) * t, z + (pz - z) * t)) return false
    }
    return true
  }

  private dances(): DanceCue[] {
    return book[this.name]?.dances ?? []
  }

  private bar(): number {
    const bpm = book[this.name]?.bpm || 80
    return 4 * 60 / bpm
  }

  private ensurePulse(): void {
    if (this.pulseBeat > 0) return
    const chart = book[this.name]
    const downs = chart?.downbeats ?? []
    let beat = chart?.beat || 0
    if (!(beat > 0.05) && downs.length >= 2) {
      const gaps = downs.slice(1).map((t, i) => (t - downs[i]) / BARS).filter((g) => g > 0.05)
      gaps.sort((a, b) => a - b)
      beat = gaps[Math.floor(gaps.length / 2)] || 0
    }
    if (!(beat > 0.05)) beat = 60 / (chart?.bpm || 80)
    this.pulseBeat = beat
    this.pulsePhase = downs[0] ?? 0
    this.downMarks = downs
    this.accentMarks = chart?.accents ?? []
    const every = this.hopEvery()
    const marks: number[] = []
    for (let i = 0; i < downs.length; i += every) marks.push(downs[i])
    this.landMarks = marks
  }

  /** How many bars between landings. Slow songs stay on every bar. */
  private hopEvery(): number {
    this.ensurePulse()
    const bar = this.pulseBeat * BARS
    if (bar >= SLOW_BAR) return 1
    if (bar >= MID_BAR) return 2
    return 3
  }

  /**
   * How far an accent may pull a landing.
   * Only a hit on this beat counts. A hit between two landings used to drag both hops onto it.
   */
  private snapReach(): number {
    this.ensurePulse()
    return Math.max(0.12, this.pulseBeat * 0.22)
  }

  /** Soonest the next sole can land. Inside this, a second hop is a stutter. */
  private minGap(): number {
    this.ensurePulse()
    const span = this.pulseBeat * BARS * this.hopEvery()
    return Math.max(1.7, span * 0.65)
  }

  /** Percussion hits written by the beat tracker. */
  private accentTimes(): number[] {
    this.ensurePulse()
    return this.accentMarks
  }

  /**
   * Where the sole and the landing sound meet the song.
   * An accent on this beat wins. With no accent, the landing stays on the beat.
   * A mark that would land inside the last hop's gap is skipped.
   */
  private nextLanding(song: number): { key: number; at: number; slot: number } {
    if (this.hopOwed) return this.nextOwed(song)
    this.ensurePulse()
    const marks = this.landMarks
    let k = this.spentSlot + 1
    if (k < 0) k = 0
    const gap = this.minGap()
    while (k < marks.length) {
      const gridAt = marks[k]
      let at = this.snapAccent(gridAt, this.snapReach(), song)
      if (at < song - 0.03) at = gridAt
      if (at - this.lastLandAt < gap) {
        const later = Math.max(at, gridAt)
        if (later - this.lastLandAt >= gap && later >= song - 0.03) at = later
        else {
          k += 1
          continue
        }
      }
      if (at >= song - 0.03) {
        return { key: k * 1000 + Math.round(at * 10), at, slot: k }
      }
      k += 1
    }
    const slot = Math.max(k, marks.length)
    return { key: slot * 1000, at: song + 999, slot }
  }

  /** The accent on this beat, when one sits there. */
  private snapAccent(gridAt: number, reach: number, song: number): number {
    let best = -1
    let bestD = reach
    for (const t of this.accentTimes()) {
      if (t < song - 0.03) continue
      const d = Math.abs(t - gridAt)
      if (d < bestD || (d === bestD && best >= 0 && t < best)) {
        bestD = d
        best = t
      }
    }
    return best >= 0 ? best : gridAt
  }

  /** After a dance, the next accent if it comes first, otherwise the next beat. */
  private nextOwed(song: number): { key: number; at: number; slot: number } {
    this.ensurePulse()
    const beat = this.nextBeat(song)
    const air = this.hopAir()
    const gap = this.minGap()
    let accent = -1
    for (const t of this.accentTimes()) {
      if (t < song - 0.03) continue
      if (t - air < song - 0.02) continue
      if (t - this.lastLandAt < gap) continue
      accent = t
      break
    }
    let at = accent >= 0 && accent <= beat.at + 0.05 ? accent : beat.at
    let guard = 0
    while (at - this.lastLandAt < gap && guard < 16) {
      at += this.pulseBeat
      guard += 1
    }
    const marks = this.landMarks
    let slot = Math.max(0, this.spentSlot + 1)
    let best = slot
    let bestD = Infinity
    for (let i = slot; i < marks.length; i++) {
      const d = Math.abs(marks[i] - at)
      if (d < bestD) {
        bestD = d
        best = i
      }
      if (marks[i] > at + gap) break
    }
    if (marks.length === 0) best = 0
    return { key: 100000 + Math.round(at * 10), at, slot: best }
  }

  /** The next pulse after a dance, still with time to leave the ground. */
  private nextBeat(song: number): { key: number; at: number } {
    this.ensurePulse()
    const beat = this.pulseBeat
    const air = Math.min(0.48, Math.max(0.28, beat * 0.5))
    let k = Math.floor((song - this.pulsePhase) / beat + 1e-4) + 1
    if (k < 1) k = 1
    let at = this.pulsePhase + k * beat
    if (at - air < song - 0.02) {
      k += 1
      at += beat
    }
    return { key: k + 100000, at }
  }

  /** Half a beat in the air, so the sole hits beat 1. */
  private hopAir(): number {
    this.ensurePulse()
    return Math.min(0.48, Math.max(0.28, this.pulseBeat * 0.5))
  }

  private spinLocked(song: number): boolean {
    for (const cue of this.dances()) {
      if (cue[1] === 'spin' && song >= cue[0] && song < cue[0] + cue[2]) return true
    }
    return false
  }

  /** A roll that overlaps a jump is skipped so the walk back to the player is not delayed. */
  private skipRolls(song: number): void {
    const dances = this.dances()
    const late = this.bar()
    for (let i = 0; i < dances.length; i++) {
      if (this.played.has(i)) continue
      const [t, kind, hold] = dances[i]
      if (kind !== 'roll') continue
      if (song + 0.2 >= t && song <= t + Math.max(hold, late)) this.played.add(i)
    }
  }

  private live(song: number, index: number, cue: DanceCue): boolean {
    if (this.played.has(index)) return false
    const [t, , hold] = cue
    if (song < t) return false
    const queued = this.queued?.index === index
    const limit = queued ? Math.max(hold, this.bar()) : hold
    if (song > t + limit + 1e-3) {
      this.played.add(index)
      return false
    }
    return true
  }

  private syncDance(song: number, body: TourBody): void {
    if (this.playing && song >= this.playing.end) this.playing = null
    const dances = this.dances()
    const locked = this.spinLocked(song)
    const live: { index: number; kind: DanceKind; at: number; hold: number }[] = []
    for (let i = 0; i < dances.length; i++) {
      const cue = dances[i]
      if (song < cue[0]) break
      if (!this.live(song, i, cue)) continue
      if (locked && RANK[cue[1]] > RANK.spin) {
        this.played.add(i)
        continue
      }
      live.push({ index: i, kind: cue[1], at: cue[0], hold: cue[2] })
    }
    if (this.playing) {
      let best: { index: number; kind: DanceKind; at: number } | null = this.queued
      for (const item of live) {
        if (item.kind === 'belly' || item.kind === 'roll') {
          this.played.add(item.index)
          if (this.queued?.index === item.index) this.queued = null
          continue
        }
        if (!best || RANK[item.kind] < RANK[best.kind]) best = item
      }
      this.queued = best && best.index !== this.playingIndex(dances) ? best : this.queued
      return
    }
    if (this.queued && (this.played.has(this.queued.index) || song - this.queued.at > this.bar())) {
      this.played.add(this.queued.index)
      this.queued = null
    }
    let best: { index: number; kind: DanceKind; at: number; hold: number } | null = null
    if (this.queued) {
      const cue = dances[this.queued.index]
      if (cue) best = { index: this.queued.index, kind: cue[1], at: cue[0], hold: cue[2] }
    }
    for (const item of live) {
      if (!best || RANK[item.kind] < RANK[best.kind]) best = item
    }
    if (!best) return
    for (const item of live) {
      if (item.index === best.index) continue
      if (item.kind === 'belly' || item.kind === 'roll') this.played.add(item.index)
      else if (!this.queued || RANK[item.kind] < RANK[this.queued.kind]) {
        this.queued = { index: item.index, kind: item.kind, at: item.at }
      }
    }
    if (this.queued?.index === best.index) this.queued = null
    this.played.add(best.index)
    const pose = best.kind === 'wobble'
      ? Math.min(4.4, Math.max(DANCE_DURATION.wobble, best.hold))
      : best.kind === 'spin' ? DANCE_DURATION.spin
      : DANCE_DURATION[best.kind]
    const remain = Math.max(0.2, best.at + (best.kind === 'wobble' ? Math.min(best.hold, 4.4) : pose) - song)
    this.playing = {
      kind: best.kind,
      start: song,
      end: song + Math.min(pose, remain),
      originX: body.x,
      originZ: body.z,
    }
    this.goal = null
  }

  private playingIndex(dances: DanceCue[]): number {
    if (!this.playing) return -1
    for (let i = 0; i < dances.length; i++) {
      if (dances[i][1] === this.playing.kind && Math.abs(dances[i][0] - this.playing.start) < 0.5) return i
    }
    return -1
  }

  private actDance(
    song: number,
    body: TourBody,
    dt: number,
    slide: (x: number, z: number, nx: number, nz: number) => { x: number; z: number },
  ): PilotFrame {
    const play = this.playing
    return { walking: false, running: false, hop: null, ring: null, dance: play ? play.kind : null }
  }
}
