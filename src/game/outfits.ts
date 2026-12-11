/** Ten full costumes. Names sit in the old preset voice: four characters, then one line. */

export type RindLook = 0 | 1 | 2

export interface OutfitDef {
  id: string
  name: string
  line: string
  price: number
  /** 0 keeps the rind grid. 1 is strawberry. 2 is a night sky. */
  look: RindLook
  spark: [number, number, number]
}

export const OUTFITS: OutfitDef[] = [
  { id: 'leaf', name: '叶间信使', line: '有只蝴蝶把信送来了', price: 6, look: 0, spark: [1, 0.55, 0.72] },
  { id: 'berry', name: '莓果茶会', line: '下午茶摆在草莓园里', price: 12, look: 1, spark: [0.95, 0.22, 0.28] },
  { id: 'star', name: '星河入梦', line: '睡觉时掉进了银河', price: 12, look: 2, spark: [1, 0.92, 0.62] },
  { id: 'walk', name: '林间远足', line: '沿着小路走到很远', price: 8, look: 0, spark: [0.96, 0.91, 0.78] },
  { id: 'xmas', name: '圣诞铃歌', line: '铃铛先唱了起来', price: 18, look: 0, spark: [0.95, 0.28, 0.32] },
  { id: 'year', name: '灯笼守岁', line: '灯笼替你守着这一夜', price: 18, look: 0, spark: [1, 0.72, 0.28] },
  { id: 'moon', name: '月下披风', line: '月亮借了一件披风', price: 12, look: 0, spark: [0.82, 0.88, 1] },
  { id: 'rain', name: '雨后蘑菇', line: '雨停了，蘑菇先撑开', price: 8, look: 0, spark: [0.45, 0.85, 0.72] },
  { id: 'honey', name: '蜂蜜围裙', line: '蜜蜂把围裙系好了', price: 8, look: 0, spark: [1, 0.82, 0.28] },
  { id: 'snow', name: '雪夜毛线', line: '雪落在毛线的针脚里', price: 12, look: 0, spark: [0.75, 0.88, 1] },
]

const OWNED_KEY = 'boluo.outfits'
const WORN_KEY = 'boluo.outfit'

export function outfitById(id: string): OutfitDef | undefined {
  return OUTFITS.find((item) => item.id === id)
}

export function readOwned(get: (key: string) => string | null): string[] {
  const raw = get(OWNED_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string' && !!outfitById(id))
  } catch {
    return []
  }
}

export function readWorn(get: (key: string) => string | null): string {
  const id = get(WORN_KEY) ?? ''
  return outfitById(id) ? id : ''
}

export function writeOwned(set: (key: string, value: string) => void, ids: string[]): void {
  set(OWNED_KEY, JSON.stringify(ids))
}

export function writeWorn(set: (key: string, value: string) => void, id: string): void {
  set(WORN_KEY, id)
}
