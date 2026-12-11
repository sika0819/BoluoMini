import type { Beat } from './lines'
import type { SayCard } from '../net/say'

export const ANGLES = [
  '看眼前的一样东西',
  '听见一个很小的声音',
  '往前滚半步',
  '把一件小事交给对方',
  '问一个不用回答的问题',
  '说这个时辰的一种颜色',
  '停一下，不催',
  '借一件不在菠萝身上的东西作比',
]

const LEDGER_KEY = 'boluo.voice.ledger'
const BANK_KEY = 'boluo.voice.bank'
const BANK_MAX = 3
const RECENT_MAX = 8

const MOTIF_WORDS: [string, string][] = [
  ['吸', '呼吸'],
  ['呼', '呼吸'],
  ['皇冠', '叶冠'],
  ['叶冠', '叶冠'],
  ['叶子', '叶冠'],
  ['圆肚', '圆肚'],
  ['果蒂', '果蒂'],
  ['果眼', '果眼'],
  ['果核', '果核'],
  ['星星', '星星'],
  ['被子', '被子'],
  ['甜', '甜'],
]

interface Ledger {
  recent: string[]
  angles: string[]
}

function readJson<T>(store: Storage | null, key: string, fallback: T): T {
  if (!store) return fallback
  try {
    const raw = store.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(store: Storage | null, key: string, value: unknown): void {
  if (!store) return
  try { store.setItem(key, JSON.stringify(value)) } catch { /* 记不住就只留在这一次运行里 */ }
}

export function motifTags(line: string): string[] {
  const tags: string[] = []
  for (const [word, tag] of MOTIF_WORDS) {
    if (line.includes(word) && !tags.includes(tag)) tags.push(tag)
  }
  return tags
}

/** 最近说过的话、用过的角度，以及每个状态最近三句服务器台词。 */
export class Voice {
  private recent: string[]
  private angles: string[]
  private bank: Record<string, string[]>
  private readonly session: Storage | null
  private readonly local: Storage | null

  constructor() {
    this.session = typeof sessionStorage === 'undefined' ? null : sessionStorage
    this.local = typeof localStorage === 'undefined' ? null : localStorage
    const ledger = readJson<Partial<Ledger>>(this.session, LEDGER_KEY, {})
    this.recent = Array.isArray(ledger.recent) ? ledger.recent.filter((line) => typeof line === 'string').slice(-RECENT_MAX) : []
    this.angles = Array.isArray(ledger.angles) ? ledger.angles.filter((line) => typeof line === 'string').slice(-4) : []
    const saved = readJson<Record<string, unknown>>(this.local, BANK_KEY, {})
    this.bank = {}
    for (const [state, lines] of Object.entries(saved)) {
      if (!Array.isArray(lines)) continue
      const kept = lines.filter((line) => typeof line === 'string' && line).slice(-BANK_MAX)
      if (kept.length) this.bank[state] = kept
    }
  }

  last(): string {
    return this.recent[this.recent.length - 1] ?? ''
  }

  card(beat: Beat, scene: string): SayCard {
    const angle = this.takeAngle()
    const openers = this.recent.map((line) => line.slice(0, 4)).filter(Boolean)
    const motifs = this.hotMotifs()
    this.saveLedger()
    return {
      intent: beat.intent,
      facts: beat.facts.slice(0, 3),
      angle,
      scene,
      openers: openers.slice(-8),
      motifs,
      recent: this.recent.slice(-RECENT_MAX),
    }
  }

  /** 这句已经说出口。 */
  hear(line: string): void {
    if (!line || line === this.last()) return
    this.recent.push(line)
    if (this.recent.length > RECENT_MAX) this.recent.shift()
    this.saveLedger()
  }

  /** 字还没打出来，服务器的句子替掉刚才先放上的那句。 */
  adopt(shown: string, next: string): void {
    if (!next) return
    if (this.recent[this.recent.length - 1] === shown) this.recent[this.recent.length - 1] = next
    else this.hear(next)
    this.saveLedger()
  }

  /** 成功的一句放进这个状态的队尾。满三句丢掉最早的。完全一样的不写入。 */
  keep(state: string, line: string): void {
    if (!state || !line) return
    const list = this.bank[state] ?? []
    if (list.includes(line)) return
    list.push(line)
    this.bank[state] = list.slice(-BANK_MAX)
    writeJson(this.local, BANK_KEY, this.bank)
  }

  /**
   * 语料接口失败时才用。该状态有缓存就从里面随机；没有才用本地备用的第一句。
   * 刚说完的那句如果还有别的可选，就避开。
   */
  pick(state: string, locals: string[], justSaid: string): string {
    const fromBank = this.choose(this.bank[state] ?? [], justSaid)
    if (fromBank) return fromBank
    const written = locals.filter((line) => line && line !== justSaid)
    return written[0] || locals[0] || ''
  }

  private choose(lines: string[], justSaid: string): string {
    const pool = lines.filter(Boolean)
    if (!pool.length) return ''
    const other = justSaid ? pool.filter((line) => line !== justSaid) : pool
    const bag = other.length ? other : pool
    return bag[Math.floor(Math.random() * bag.length)] ?? ''
  }

  private takeAngle(): string {
    const fresh = ANGLES.filter((angle) => !this.angles.includes(angle))
    const bag = fresh.length ? fresh : ANGLES
    const angle = bag[Math.floor(Math.random() * bag.length)] ?? ANGLES[0]
    this.angles.push(angle)
    if (this.angles.length > 4) this.angles.shift()
    return angle
  }

  private hotMotifs(): string[] {
    const tags: string[] = []
    for (const line of this.recent) {
      for (const tag of motifTags(line)) {
        if (!tags.includes(tag)) tags.push(tag)
      }
    }
    return tags
  }

  private saveLedger(): void {
    const ledger: Ledger = { recent: this.recent, angles: this.angles }
    writeJson(this.session, LEDGER_KEY, ledger)
  }
}
