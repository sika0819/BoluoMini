import { BREATH_CYCLE_S } from '../actor/skin'
import { sayLine } from '../net/say'
import {
  askBeat,
  bedBeat,
  breathBeat,
  gestureBeat,
  isGestureState,
  isWeatherState,
  meetBeat,
  PERIOD_NAMES,
  periodBeat,
  sceneNote,
  songBeat,
  slowBeat,
  wanderBeat,
  weatherBeat,
  weatherState,
  type Beat,
  type Choice,
  type GestureName,
  type WeatherKind,
} from './lines'
import { Voice } from './voice'

const READ_MIN_MS = 3200
const READ_PER_CHAR_MS = 40
const OFFER_HOLD_MS = 4200
const ASK_HOLD_MS = 8000
/** 引导说完后，再留两个整轮，让人跟着圆圈做完。 */
const BREATH_HOLD_MS = BREATH_CYCLE_S * 2 * 1000
const BREATH_GAP_MIN = 2 * 60 * 1000
const BREATH_GAP_MAX = 5 * 60 * 1000
const MET_KEY = 'boluo.met'
const BED_KEY = 'boluo.bedtime'
const SCRIPT_STATES = new Set(['见面', '慢下来', '四处走走', '导览结束', '该睡了', '深呼吸'])

export interface TalkWorld {
  now: number
  loading: boolean
  covered: boolean
  period: number
  hour: number
  day: string
  weather: WeatherKind
  weatherLevel: number
  stepping: boolean
  trackId: string
  tourAsk: boolean
  tourOn: boolean
  /** HUD 已经收起，沉浸圆圈在画面上。 */
  immersed: boolean
}

export interface TalkFace {
  gen: number
  rev: number
  text: string
  choice: Choice | null
  visible: boolean
  /** 这一句已经开口，语料还没回来。这时候不要把上一句留在画面上。 */
  waiting: boolean
  /** 正在带这一轮深呼吸。圆圈上的字跟着节拍换。 */
  guiding: boolean
}

export type TalkAction =
  | { type: 'tour'; on: boolean }
  | { type: 'tour-next' }
  | { type: 'play-default' }

interface ReadyLine {
  state: string
  scene: string
  text: string
}

/**
 * 一次只显示一句。进场按顺序接完；天气、时段、歌曲各留最后一次。
 * 时段、天气、歌曲对不上当前这句时，立刻换成当前状态，不把上一句再露出来。
 * 点了另一首歌只说一句。先等语料，没有再才用写好的那句。
 */
export class Talk {
  private readonly voice = new Voice()
  /** 0 还没见面，1 要说慢下来，2 要问四处走走，3 进场结束。 */
  private introPhase = 0
  private again = false
  /** 这一次见面是第一次。换时段时还用第一次的说法。 */
  private opening = false
  /** 当前这句开场时的时段。见面句用来对上问候。 */
  private linePeriod = -1
  private bedDay = ''
  private pendingBed = false
  private pendingAsk = false
  private askArmed = false
  private askTimedOut = false
  private pendingPeriod: number | null = null
  private spokenPeriod = -1
  private pendingWeather = ''
  /** 已经按这个天气排过队。再变一档，哪怕回到刚才那档，也要再要一句。 */
  private latchedWeather = ''
  private pendingGesture: GestureName | null = null
  private pendingSong = ''
  private readonly spokenSong = new Set<string>()
  private readonly quietSong = new Set<string>()
  private trackNoted = false
  private heardTrack = ''
  private booted = false
  /** 见面这句已经说完。在这之前不报天气。 */
  private greeted = false

  private period = 0
  private hour = 0
  private weather: WeatherKind = 'clear'
  private weatherLevel = 1
  private weatherKey = ''
  private stepping = false
  private trackId = ''
  private tourAsk = false
  private tourOn = false
  private immersed = false
  private now = 0
  /** 下一次深呼吸引导。离开沉浸就清掉，回来重新等几分钟。 */
  private breathDue = 0
  private scene = ''

  private showing: Beat | null = null
  private text = ''
  private gen = 0
  private rev = 0
  private holdAt = -1
  private coverAt = -1
  private locked = false
  private flightGen = 0
  private flightState = ''
  /** 当前这趟语料已经说出口了。再说同一状态要重新要一句。 */
  private spent = false
  private flight: Promise<string | null> = Promise.resolve(null)
  private ready: ReadyLine | null = null

  constructor() {
    try { this.again = localStorage.getItem(MET_KEY) === '1' } catch { this.again = false }
    try { this.bedDay = localStorage.getItem(BED_KEY) ?? '' } catch { this.bedDay = '' }
  }

  face(): TalkFace {
    const text = this.showing ? this.text : ''
    return {
      gen: this.gen,
      rev: this.rev,
      text,
      choice: this.showing?.choice ?? null,
      visible: this.showing != null && text.length > 0,
      waiting: this.showing != null && text.length === 0,
      guiding: this.showing?.state === '深呼吸' && text.length > 0,
    }
  }

  /**
   * 更新格子。covered 时不开新口，也不自动接下一句。
   * typedGen 是界面上已经打完的那一句编号。revealed 表示当前这句已经露出过字。
   */
  sync(world: TalkWorld, typedGen: number, revealed = false): TalkAction | null {
    if (world.loading) return null
    this.note(world)
    if (this.showing?.state === '深呼吸' && !world.immersed) this.dropShowing()
    this.align()
    if (world.covered) {
      if (this.holdAt >= 0 && this.coverAt < 0) this.coverAt = world.now
      this.armFollow()
      return null
    }
    if (this.coverAt >= 0) {
      if (this.holdAt >= 0) this.holdAt += world.now - this.coverAt
      this.coverAt = -1
    }
    const typed = this.showing != null && typedGen === this.gen
    if (revealed && typed) this.locked = true
    let action: TalkAction | null = null
    if (this.showing && typed) {
      if (this.holdAt < 0) this.holdAt = world.now
      else if (world.now - this.holdAt >= this.holdMs()) action = this.advance(this.showing.choice != null)
    }
    if (!this.showing) this.beginNext()
    this.armFollow()
    return action
  }

  /** 普通句：立刻下一句。带按钮的句子不从这里结束。 */
  skip(): void {
    if (!this.showing || this.showing.choice) return
    this.advance(false)
    if (!this.showing) this.beginNext()
    this.armFollow()
  }

  chooseStep(yes: boolean): TalkAction {
    this.closeChoice('step')
    if (!this.showing) this.beginNext()
    return yes ? { type: 'tour', on: true } : { type: 'play-default' }
  }

  chooseAsk(yes: boolean): TalkAction {
    this.pendingAsk = false
    this.askArmed = true
    this.closeChoice('ask')
    if (!this.showing) this.beginNext()
    return yes ? { type: 'tour-next' } : { type: 'tour', on: false }
  }

  /** 外面已经开始带路或放歌，正在问的四处走走收起。 */
  leaveStep(): void {
    this.closeChoice('step')
  }

  /** 点了菠萝。按它刚换成的动作向语料要一句。 */
  poke(name: GestureName): void {
    this.pendingGesture = name
    if (!this.greeted || this.showing?.choice) return
    if (this.introPhase < 3) this.introPhase = 3
    if (this.showing) this.dropShowing()
  }

  /** 这次询问被外面关掉。 */
  leaveAsk(): void {
    this.pendingAsk = false
    this.askArmed = true
    this.closeChoice('ask')
  }

  /** 自己走进导览的这一首不说，四处走走也收起。 */
  muteSong(trackId: string): void {
    if (trackId) {
      this.quietSong.add(trackId)
      if (this.pendingSong === trackId) this.pendingSong = ''
    }
    this.leaveStep()
  }

  /** 点了另一首歌。这句要说，不看是不是正在带路。 */
  cutSong(trackId: string): void {
    if (!trackId) return
    this.trackNoted = true
    this.heardTrack = trackId
    this.quietSong.delete(trackId)
    this.spokenSong.delete(trackId)
    this.pendingSong = trackId
    if (!this.greeted || this.showing?.choice) return
    if (this.introPhase < 3) this.introPhase = 3
    if (this.showing) this.dropShowing()
  }

  private note(world: TalkWorld): void {
    this.period = ((world.period % 4) + 4) % 4
    this.hour = world.hour
    this.weather = world.weather
    this.weatherLevel = world.weatherLevel
    this.weatherKey = weatherState(world.weather, world.weatherLevel) ?? ''
    this.stepping = world.stepping
    this.trackId = world.trackId
    this.tourAsk = world.tourAsk
    this.tourOn = world.tourOn
    this.immersed = world.immersed
    this.now = world.now
    this.scene = sceneNote(this.period, world.weather, world.weatherLevel)
    this.watchBreath()

    if (!this.booted) {
      this.booted = true
      this.spokenPeriod = this.period
      this.latchedWeather = this.weatherKey
      // 进场时的天气先记着，等见面问候说完再报。
      this.pendingWeather = this.weatherKey
    }
    this.pendingPeriod = this.period === this.spokenPeriod ? null : this.period
    if (this.weatherKey !== this.latchedWeather) {
      this.latchedWeather = this.weatherKey
      this.pendingWeather = this.weatherKey
    }
    this.silenceWeather()

    const id = world.trackId
    if (!this.trackNoted && id) {
      this.trackNoted = true
      this.heardTrack = id
      this.quietSong.add(id)
    } else if (this.trackNoted && id !== this.heardTrack) {
      const previous = this.heardTrack
      this.heardTrack = id
      if (previous) this.quietSong.delete(previous)
      if (this.stepping && id && !this.quietSong.has(id) && !this.spokenSong.has(id)) this.pendingSong = id
      else if (this.pendingSong !== id) this.pendingSong = ''
    }

    if (this.period === 3 && Math.floor(world.hour) === 22 && world.day && this.bedDay !== world.day) {
      this.bedDay = world.day
      try { localStorage.setItem(BED_KEY, world.day) } catch { /* 记不住就这一次会话里不再重复 */ }
      this.pendingBed = true
    }

    if (!world.tourAsk) {
      this.askTimedOut = false
      this.askArmed = false
      this.pendingAsk = false
      if (this.showing?.choice === 'ask') this.dropShowing()
    } else if (!this.askTimedOut && !this.askArmed) {
      this.askArmed = true
      this.pendingAsk = true
    }
  }

  private holdMs(): number {
    const beat = this.showing
    if (!beat) return READ_MIN_MS
    if (beat.state === '深呼吸') return BREATH_HOLD_MS
    if (beat.wait === 'ask') return ASK_HOLD_MS
    if (beat.wait === 'offer') return OFFER_HOLD_MS
    return Math.max(READ_MIN_MS, this.text.length * READ_PER_CHAR_MS)
  }

  private advance(fromChoiceTimeout: boolean): TalkAction | null {
    const beat = this.showing
    if (beat?.state === '见面') this.greeted = true
    this.dropShowing()
    if (!beat) return null
    if (beat.choice === 'ask' && fromChoiceTimeout) {
      this.askTimedOut = true
      this.pendingAsk = false
      this.askArmed = true
      return { type: 'tour', on: false }
    }
    if (beat.choice === 'step' && fromChoiceTimeout) return { type: 'play-default' }
    return null
  }

  private beginNext(): void {
    const beat = this.nextBeat()
    if (beat) this.begin(beat)
  }

  /** 问候没说完只接见面。说完后若有天气，先报天气，再接进场。 */
  private nextBeat(): Beat | null {
    if (!this.greeted) {
      if (this.introPhase !== 0) return null
      return this.takeIntro()
    }
    if (this.introPhase === 1) {
      const weather = this.takePendingWeather()
      if (weather) return weather
    }
    return this.takeIntro() ?? (this.introPhase >= 3 ? this.takeBark() : null)
  }

  private takeIntro(): Beat | null {
    if (this.introPhase === 0) {
      this.introPhase = 1
      const again = this.again
      this.opening = !again
      this.again = true
      try { localStorage.setItem(MET_KEY, '1') } catch { /* 记不住就每次都当第一次见面 */ }
      return meetBeat(this.period, again)
    }
    if (this.introPhase === 1) {
      this.introPhase = 2
      return slowBeat()
    }
    if (this.introPhase === 2) {
      this.introPhase = 3
      if (this.tourOn) return null
      return wanderBeat()
    }
    return null
  }

  private takeBark(): Beat | null {
    if (this.pendingGesture) {
      const name = this.pendingGesture
      this.pendingGesture = null
      return gestureBeat(name)
    }
    const weather = this.takePendingWeather()
    if (weather) return weather
    if (this.pendingBed) {
      this.pendingBed = false
      return bedBeat()
    }
    if (this.pendingAsk) {
      this.pendingAsk = false
      return askBeat()
    }
    if (this.pendingSong && this.pendingSong === this.trackId) {
      const id = this.pendingSong
      this.pendingSong = ''
      this.spokenSong.add(id)
      return songBeat(id)
    }
    if (this.pendingPeriod != null && this.pendingPeriod === this.period) {
      const period = this.pendingPeriod
      this.pendingPeriod = null
      this.spokenPeriod = period
      return periodBeat(period)
    }
    return this.takeBreath()
  }

  /** 沉浸里才计时。这一轮说完，再隔两到五分钟。 */
  private watchBreath(): void {
    const calm = this.immersed && this.introPhase >= 3 && !this.tourOn
    if (!calm) {
      this.breathDue = 0
      return
    }
    if (this.showing?.state === '深呼吸') return
    if (this.breathDue <= 0) this.breathDue = this.now + this.breathGap()
  }

  private breathGap(): number {
    return BREATH_GAP_MIN + Math.random() * (BREATH_GAP_MAX - BREATH_GAP_MIN)
  }

  private takeBreath(): Beat | null {
    if (this.breathDue <= 0 || this.now < this.breathDue) return null
    // 等到这一轮的吸气开始，字和圆圈才对得上。
    const into = (this.now / 1000) % BREATH_CYCLE_S
    if (into > 0.4) return null
    this.breathDue = 0
    return breathBeat()
  }

  /** 画面上的句子已经不是现在的时段、天气或歌，就撤掉，等下一句接上。 */
  private align(): void {
    const beat = this.showing
    if (!beat || beat.choice) return
    if (!this.greeted && isWeatherState(beat.state)) {
      this.dropShowing()
      const greet = this.introPhase === 0 ? this.takeIntro() : meetBeat(this.period, !this.opening)
      if (greet) this.begin(greet)
      return
    }
    if (beat.state === '见面' && this.linePeriod !== this.period) {
      this.dropShowing()
      this.begin(meetBeat(this.period, !this.opening))
      return
    }
    if (this.introPhase < 3) {
      if (beat.state === '见面' || !this.switched()) return
      this.introPhase = 3
      this.dropShowing()
      return
    }
    if (this.pendingWeather && beat.state !== this.pendingWeather) {
      this.dropShowing()
      return
    }
    if (!this.stale(beat) && !this.outranked(beat)) return
    this.dropShowing()
  }

  private switched(): boolean {
    const weather = this.greeted && this.pendingWeather !== ''
    return this.pendingPeriod != null || weather || this.pendingSong !== ''
  }

  /** 问候说完才领天气。关掉的档位不领。 */
  private takePendingWeather(): Beat | null {
    if (!this.greeted || !this.pendingWeather || this.pendingWeather !== this.weatherKey) return null
    const beat = weatherBeat(this.weather, this.weatherLevel)
    if (!beat) {
      this.pendingWeather = ''
      return null
    }
    this.pendingWeather = ''
    return beat
  }

  private stale(beat: Beat): boolean {
    if (PERIOD_NAMES.includes(beat.state)) return beat.state !== PERIOD_NAMES[this.period]
    if (isWeatherState(beat.state)) return beat.state !== this.weatherKey
    if (beat.state === '该睡了') return this.period !== 3
    if (this.songState(beat.state)) return beat.state !== this.trackId
    return false
  }

  /** 新的歌压过时段和天气，新的时段压过天气。刚切来的这一档先说完，不中途撤掉。 */
  private outranked(beat: Beat): boolean {
    if (isWeatherState(beat.state) && beat.state === this.weatherKey) return false
    if (!this.worldLine(beat)) return false
    const next = this.peekBark()
    if (!next || next.state === beat.state) return false
    if (this.songState(next.state) && !this.songState(beat.state)) return true
    return PERIOD_NAMES.includes(next.state) && isWeatherState(beat.state)
  }

  private worldLine(beat: Beat): boolean {
    return PERIOD_NAMES.includes(beat.state) || isWeatherState(beat.state) || this.songState(beat.state)
  }

  private songState(state: string): boolean {
    return !SCRIPT_STATES.has(state) && !PERIOD_NAMES.includes(state) && !isWeatherState(state) && !isGestureState(state)
  }

  /** 关掉的天气不要再把已经要到的那句说出来。 */
  private silenceWeather(): void {
    if (this.ready && isWeatherState(this.ready.state) && this.ready.state !== this.weatherKey) this.ready = null
    if (!isWeatherState(this.flightState) || this.flightState === this.weatherKey) return
    this.flightGen += 1
    this.flightState = ''
  }

  private begin(beat: Beat): void {
    this.showing = beat
    this.linePeriod = this.period
    this.holdAt = -1
    this.locked = false
    this.gen += 1
    if (beat.state === '深呼吸') {
      const line = this.voice.pick(beat.state, beat.lines, this.voice.last())
      this.text = line
      this.rev += 1
      this.spent = true
      this.voice.hear(line)
      return
    }
    const gen = this.gen
    const state = beat.state
    this.ensure(beat)
    const flight = this.flight
    const flightId = this.flightGen
    const ready = this.ready?.state === state && this.ready.scene === this.scene ? this.ready.text : ''
    if (ready) {
      this.ready = null
      this.spent = true
      this.text = ready
      this.rev += 1
      this.voice.hear(ready)
      return
    }
    this.text = ''
    this.rev += 1
    this.land(beat, gen, flightId, flight)
  }

  /** 语料回来后写上这一句。没问到才用写好的那句，不再另开一段。 */
  private land(beat: Beat, gen: number, flightId: number, flight: Promise<string | null>): void {
    const state = beat.state
    void flight.then((next) => {
      if (this.gen !== gen || this.showing?.state !== state) return
      if (flightId !== this.flightGen && this.flightState === state) return
      if (!next) {
        if (!this.text) this.useWritten(beat)
        else this.spent = true
        return
      }
      if (this.ready?.state === state) this.ready = null
      if (this.text === next) {
        this.spent = true
        return
      }
      if (this.locked && this.text) {
        this.spent = true
        return
      }
      const prev = this.text
      this.text = next
      this.rev += 1
      this.spent = true
      if (prev) this.voice.adopt(prev, next)
      else this.voice.hear(next)
    })
  }

  /** 见面问候的接口没回来。用写好的那句，不再请求。 */
  private useWritten(beat: Beat): void {
    const line = beat.lines[0] ?? ''
    if (!line || this.showing?.state !== beat.state) {
      if (!this.text) this.dropShowing()
      return
    }
    this.text = line
    this.rev += 1
    this.spent = true
    this.voice.hear(line)
  }

  /** 当前句还在时，先去准备后面那句，点下去就能接上。 */
  private armFollow(): void {
    if (this.showing && !this.text) return
    const beat = this.follow()
    if (!beat || beat.state === this.showing?.state) return
    this.ensure(beat)
  }

  /** 这一状态还没有一句对得上此刻的语料时，再向接口要一句。 */
  private ensure(beat: Beat): void {
    if (this.flightState !== beat.state || this.spent) {
      this.prepare(beat)
      return
    }
    const ready = this.ready
    if (ready && (ready.state !== beat.state || ready.scene !== this.scene)) this.prepare(beat)
  }

  private follow(): Beat | null {
    if (!this.greeted) return null
    if (this.introPhase === 1) return slowBeat()
    if (this.showing?.state === '慢下来') return this.tourOn ? this.peekBark() : wanderBeat()
    if (!this.showing && this.introPhase < 3) return null
    return this.peekBark()
  }

  private peekBark(): Beat | null {
    if (!this.greeted || this.introPhase < 3) return null
    if (this.pendingGesture) return gestureBeat(this.pendingGesture)
    if (this.pendingWeather && this.pendingWeather === this.weatherKey) return weatherBeat(this.weather, this.weatherLevel)
    if (this.pendingBed) return bedBeat()
    if (this.pendingAsk) return askBeat()
    if (this.pendingSong && this.pendingSong === this.trackId) return songBeat(this.pendingSong)
    if (this.pendingPeriod != null && this.pendingPeriod === this.period) return periodBeat(this.pendingPeriod)
    return null
  }

  private prepare(beat: Beat): void {
    const state = beat.state
    const scene = this.scene
    const flight = ++this.flightGen
    this.flightState = state
    this.spent = false
    this.ready = null
    const card = this.voice.card(beat, scene)
    this.flight = sayLine(card).then((text) => {
      if (text) this.voice.keep(state, text)
      if (flight !== this.flightGen) return text
      if (text && !this.spent) this.ready = { state, scene, text }
      if (this.showing?.state !== state || this.text) return text
      if (!text) {
        if (state !== '见面' && !this.songState(state)) this.dropShowing()
        return null
      }
      this.ready = null
      this.spent = true
      this.text = text
      this.rev += 1
      this.voice.hear(text)
      return text
    })
  }

  private dropShowing(): void {
    if (!this.showing) return
    this.showing = null
    this.text = ''
    this.holdAt = -1
    this.locked = true
    this.gen += 1
    this.rev += 1
  }

  private closeChoice(choice: Choice): void {
    if (this.showing?.choice !== choice) return
    this.dropShowing()
  }
}
