import { TRACKS } from './catalog'
import { tourLine } from './tour-lines'

export const PERIOD_NAMES = ['清晨', '正午', '黄昏', '夜晚']

const HELLO = ['早上好~菠萝丁', '中午好~菠萝丁', '下午好~菠萝丁', '晚上好~菠萝丁']

export type Choice = 'step' | 'ask'
export type Wait = 'read' | 'offer' | 'ask'

export interface Beat {
  /** 缓存和去重用的状态名。 */
  state: string
  intent: string
  facts: string[]
  /** 服务器没有句子时用的本地句，按书写顺序。 */
  lines: string[]
  choice: Choice | null
  wait: Wait
  /** 进场脚本的下一句。空字符串表示这句不是脚本，或脚本到此结束。 */
  next: '' | 'slow' | 'wander'
}

export function sceneNote(period: number, weather: WeatherKind, level: number): string {
  const when = PERIOD_NAMES[((period % 4) + 4) % 4] ?? ''
  return `${when}，${skyName(weather, level)}`
}

export type WeatherKind = 'clear' | 'cloud' | 'rain' | 'fog' | 'wind'

function tierIndex(level: number): number {
  return Math.max(0, Math.min(2, Math.round(level) - 1))
}

export function skyName(kind: WeatherKind, level: number): string {
  if (kind === 'cloud') return '多云'
  if (kind === 'clear' || level <= 0) return '晴'
  if (kind === 'rain') return ['小雨', '中雨', '大雨'][tierIndex(level)]
  if (kind === 'wind') return ['小风', '中风', '大风'][tierIndex(level)]
  if (kind === 'fog') return ['薄雾', '中雾', '浓雾'][tierIndex(level)]
  return '晴'
}

const WEATHER_STATES = new Set([
  '晴', '多云',
  '小雨', '中雨', '大雨',
  '小风', '中风', '大风',
  '薄雾', '中雾', '浓雾',
])

/** 关掉的档位不说话。晴、多云，以及雨风雾的每一档，各有自己的状态名。 */
export function weatherState(kind: WeatherKind, level: number): string | null {
  if (kind === 'clear') return '晴'
  if (kind === 'cloud') return '多云'
  if (level <= 0) return null
  if (kind !== 'rain' && kind !== 'wind' && kind !== 'fog') return null
  return skyName(kind, level)
}

export function isWeatherState(state: string): boolean {
  return WEATHER_STATES.has(state)
}

export function meetBeat(period: number, again: boolean): Beat {
  const index = ((period % 4) + 4) % 4
  const hello = HELLO[index] ?? HELLO[0]
  const when = PERIOD_NAMES[index] ?? ''
  if (again) {
    return {
      state: '见面',
      intent: `用${hello}开头，然后说又见面了菠萝丁`,
      facts: [when, '不是第一次见面', `招呼：${hello}`],
      lines: [
        `${hello}，又见面了菠萝丁`,
        `${hello}。又见面了菠萝丁。`,
        '又见面了菠萝丁',
      ],
      choice: null,
      wait: 'read',
      next: 'slow',
    }
  }
  return {
    state: '见面',
    intent: `用${hello}开头，再自我介绍：我是甜美可爱的菠萝，今天开始我们做朋友吧`,
    facts: [when, '第一次见面', `招呼：${hello}`],
    lines: [
      `${hello}，我是甜美可爱的菠萝，今天开始我们做朋友吧～`,
      `${hello}。我是甜美可爱的菠萝，今天开始我们做朋友吧。`,
      `${hello}，我是甜美可爱的菠萝。你来了，我们就从今天做朋友吧。`,
    ],
    choice: null,
    wait: 'read',
    next: 'slow',
  }
}

/** 沉浸里隔几分钟说一次。句子写死秒数，不交给语料改。 */
export function breathBeat(): Beat {
  return {
    state: '深呼吸',
    intent: '请对方跟着圆圈呼吸',
    facts: ['吸气四秒', '屏息三秒', '呼气四秒'],
    lines: [
      '跟着圆圈。吸气四秒，屏住三秒，再呼气四秒。',
      '一起呼吸。吸四秒，停三秒，呼四秒。圆圈会带着你。',
    ],
    choice: null,
    wait: 'read',
    next: '',
  }
}

export function slowBeat(): Beat {
  return {
    state: '慢下来',
    intent: '请对方跟着放慢',
    facts: ['身边有一点甜甜的味道', '不用赶路'],
    lines: [
      '闻到了吗？我身上有点甜甜的菠萝香。跟着这个味道，慢慢吸——慢慢呼——。我就在这儿，陪你一起慢下来，给好心情续个航～',
      '先别急。我在你旁边，我们把这一步放慢一点。',
      '路还在。你跟着我，慢慢来就好。',
    ],
    choice: null,
    wait: 'read',
    next: 'wander',
  }
}

export function wanderBeat(): Beat {
  return {
    state: '四处走走',
    intent: '问要不要一起去看看',
    facts: ['可以一起走一段', '不去也没关系'],
    lines: [
      '跟我一起，四处走走，看看风景吧。',
      '要不要跟着我去旁边看看？你点头，我就带路。',
      '我可以带你走一段。想去的话，就跟我来。',
    ],
    choice: 'step',
    wait: 'offer',
    next: '',
  }
}

export function askBeat(): Beat {
  return {
    state: '导览结束',
    intent: '轻轻问还走不走',
    facts: ['这一段已经走完', '可以再去一个地方，也可以留下'],
    lines: [
      '我圆滚滚地走到你脚边啦——要不要，去其他地方转转？我带路，你跟着，咱们谁也不许落下谁',
      '这一段走完啦。还要去别的地方看看吗？',
      '我回到你脚边了。还继续走，还是就停在这儿？',
    ],
    choice: 'ask',
    wait: 'ask',
    next: '',
  }
}

export function bedBeat(): Beat {
  return {
    state: '该睡了',
    intent: '提醒二十二点，不催',
    facts: ['现在是二十二点', '只提醒一句'],
    lines: [
      '22点啦——星星都回窝了，菠萝丁，我不催你，只提醒一句：被子已经替你暖好了，就差你了~',
      '二十二点了。我不催你，只说一句：可以去休息了。',
      '时间到二十二点了。你要是想睡，我就在这儿安静一会儿。',
    ],
    choice: null,
    wait: 'offer',
    next: '',
  }
}

const PERIOD_LINES: string[][] = [
  [
    '早呀——露水刚给我皇冠上的叶子洗过脸，太阳正踮着脚尖，亲吻我的脸颊',
    '清晨到了。光还软，我们不用着急出门。',
    '早上了。你要是刚醒，就先在这儿站一会儿。',
  ],
  [
    '正午的光最直，也最诚实——我要被晒成菠萝干了',
    '正午了。太阳在头顶，我们找一块不那么亮的地方。',
    '中午到了。光很直，你不用赶，我陪你停一停。',
  ],
  [
    '黄昏把天染成了菠萝糖浆的颜色，云在慢慢化开，你也别急着赶路。',
    '黄昏了。天色慢慢暗下来，这一段可以走得更慢。',
    '傍晚到了。路还在，不过不必现在走完。',
  ],
  [
    '夜深了，星星是撒在天上的菠萝丁——数着数着，就把今天轻轻放下了。',
    '夜晚到了。四周静下来，我就在你旁边。',
    '天黑了。今天的路可以先放到这里。',
  ],
]

export function periodBeat(period: number): Beat {
  const index = ((period % 4) + 4) % 4
  const when = PERIOD_NAMES[index] ?? ''
  return {
    state: when,
    intent: '说这个时辰到了，不赶路',
    facts: [when],
    lines: PERIOD_LINES[index] ?? PERIOD_LINES[0],
    choice: null,
    wait: 'read',
    next: '',
  }
}

const WEATHER_LINES: Record<'rain' | 'wind' | 'fog', string[][]> = {
  rain: [
    ['雨在给我梳头呢——一根一根，轻轻的。', '下小雨了。雨很轻，我们不用躲得很急。', '小雨落下来了。你要是想站一会儿，我就陪着。'],
    ['雨是天空在写长信，字迹有点急，但每一滴都认得你的窗。', '雨变大了一些。我们走慢一点，看清脚下。', '中雨了。声音密了，我还在你旁边。'],
    ['雨把世界泡成了一罐菠萝糖水，咱们躲在罐子里，听外面咕嘟咕嘟。', '雨很大。先找个地方停一下，不着急走。', '大雨来了。我们等它小一点再走也行。'],
  ],
  wind: [
    ['风路过时摸了摸我的叶子冠，没说话，但意思到了。', '起风了。风不大，我们照样可以慢慢走。', '有风。你要是觉得凉，就靠我近一点。'],
    ['风在街角翻跟头，把菠萝的香气吹给三条街外的蒲公英了。', '风比刚才大。我们顺着它走，不必跟它抢。', '风变强了。一步一步来，我在前面。'],
    ['风不讲道理，但你要记得——它吹不倒一颗心里有甜味的果子。', '风很大。先站稳，等这一阵过去。', '大风来了。我们先别急着往前。'],
  ],
  fog: [
    ['云朵掉下来了一角，软软地搭在肩膀上，别抖落它。', '起雾了。雾不厚，看清我这一步就够。', '有薄雾。路还在，只是要走得近一点。'],
    ['雾把路藏起来了一半，剩下的那一半，刚好够我们慢慢走。', '雾浓了一些。你跟着我，我们只看眼前这一截。', '雾变浓了。不着急，一步还能看见一步。'],
    ['雾里什么都看不清——除了我的小肚皮，它是亮亮的。', '雾很浓。先别走远，我就在你面前。', '浓雾里路不好认。我们停在这儿等一等也行。'],
  ],
}

const SKY_LINES: Record<'clear' | 'cloud', string[]> = {
  clear: ['天晴了。光落在叶子上，我们可以慢慢走。', '天是晴的。这一段路看得清，不用赶。'],
  cloud: ['云多了一些。太阳还在，只是软一点。', '多云了。光不刺眼，正好慢慢走。'],
}

export function weatherBeat(kind: WeatherKind, level: number): Beat | null {
  const name = weatherState(kind, level)
  if (!name) return null
  const lines = kind === 'clear' || kind === 'cloud'
    ? SKY_LINES[kind]
    : WEATHER_LINES[kind][tierIndex(level)]
  return {
    state: name,
    intent: '用这一档天气说眼前的一件事',
    facts: [name],
    lines,
    choice: null,
    wait: 'read',
    next: '',
  }
}

export type GestureName = 'stand' | 'wave' | 'sit' | 'lie'

const GESTURE: Record<GestureName, { state: string; intent: string; fact: string }> = {
  wave: { state: '挥手', intent: '挥了挥手，跟对方打个招呼', fact: '正在挥手' },
  sit: { state: '坐下', intent: '坐下了，请对方也歇一歇', fact: '正在坐下' },
  lie: { state: '躺下', intent: '躺下来了，说不用着急起来', fact: '正在躺着' },
  stand: { state: '站起来', intent: '站起来了，说还在旁边', fact: '正站着' },
}

export function isGestureState(state: string): boolean {
  return Object.values(GESTURE).some((item) => item.state === state)
}

export function gestureBeat(name: GestureName): Beat {
  const item = GESTURE[name]
  return {
    state: item.state,
    intent: item.intent,
    facts: [item.fact],
    lines: [item.fact],
    choice: null,
    wait: 'read',
    next: '',
  }
}

function trackTitle(trackId: string): string {
  return TRACKS.find((track) => track.name === trackId)?.label || '这首歌'
}

export function songBeat(trackId: string): Beat {
  const title = trackTitle(trackId)
  return {
    state: trackId,
    intent: '切到这首歌，用歌名里的意象说一句',
    facts: [`歌名是${title}`],
    lines: [tourLine(trackId)],
    choice: null,
    wait: 'read',
    next: '',
  }
}
