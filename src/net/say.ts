const WAIT_MS = 12000
const SAY_URL = 'https://polished-forest-5f20.sika0819.workers.dev/api/say'

export interface SayCard {
  intent: string
  facts: string[]
  angle: string
  scene: string
  openers: string[]
  motifs: string[]
  recent: string[]
}

/** Localhost asks the dev server. Any other page asks the Worker. No location keeps the written line. */
export function voiceReady(): boolean {
  return typeof location !== 'undefined'
}

function sayEndpoint(): string {
  const host = location.hostname
  if (host === '127.0.0.1' || host === 'localhost') return '/api/say'
  return SAY_URL
}

function clip(lines: string[], count: number, each: number): string[] {
  return lines.filter(Boolean).slice(-count).map((line) => line.slice(0, each))
}

/** The server line, or null when the request fails. */
export function sayLine(card: SayCard): Promise<string | null> {
  if (!voiceReady() || !card.intent) return Promise.resolve(null)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), WAIT_MS)
  return fetch(sayEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      intent: card.intent.slice(0, 80),
      facts: clip(card.facts, 3, 48),
      angle: card.angle.slice(0, 32),
      scene: card.scene.slice(0, 24),
      openers: clip(card.openers, 8, 8),
      motifs: clip(card.motifs, 12, 8),
      recent: clip(card.recent, 8, 140),
    }),
    signal: ctrl.signal,
  }).then(async (res) => {
    if (!res.ok) return null
    const data = await res.json() as { text?: unknown }
    const text = typeof data.text === 'string' ? data.text.trim() : ''
    if (!text || text.length > 120) return null
    return text
  }).catch(() => null).finally(() => clearTimeout(timer))
}
