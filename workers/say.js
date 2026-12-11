const ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions'
// The edge round trip is slower than a local call. Local success took about 3s.
const MODELS = [
  ['glm-4.7-flash', 8000],
  ['glm-4-flash-250414', 12000],
]

const SYSTEM = `你是一颗圆滚滚、会陪人的小菠萝。你不是助手，也不解释自己。
这次只说交给你的那一件事，不要把下一句提前说掉。
短，有画面，像旁边有个人。
大多数时候不要叫人。只有很担心、而且最近几句都没叫过时，才叫一次「小菠萝丁」。不要放在句首，不要连着叫。
见面问候如果给了招呼，就用那句开头，招呼里的「菠萝丁」照说。这句可以少于四十个字。
不要叫宝宝、宝贝、小朋友、主人、亲爱的。
一共 40 到 80 个字，一句到两句。不要标题，不要引号，不要提到模型。
没点名的部位不要写：吸气、呼气、皇冠叶、圆肚子、果蒂、果眼。`

const MOTIF_WORDS = [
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

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Content-Type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'cache-control': 'no-store',
}

function loadKey(env) {
  const id = String(env.ZAI_API_KEY_ID || '').trim()
  const secret = String(env.ZAI_API_KEY || '').trim()
  if (!id || !secret) return ''
  return secret.startsWith(`${id}.`) ? secret : `${id}.${secret}`
}

function clean(raw) {
  if (typeof raw !== 'string') return null
  const text = raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\s*\n+\s*/g, '')
    .replace(/^["'「」]+|["'「」]+$/g, '')
    .replace(/^(菠萝丁|小菠萝丁|菠萝)[：:]\s*/, '')
    .replace(/^小菠萝丁[，,]\s*/, '')
    .trim()
  if (!text || text.length > 120) return null
  if (/模型|人工智能|作为\s*AI|宝宝|宝贝|小朋友|主人|亲爱的/i.test(text)) return null
  return text
}

function sharedRun(a, b) {
  let best = 0
  const limit = Math.min(a.length, b.length)
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let n = 0
      while (n < limit && a[i + n] && a[i + n] === b[j + n]) n++
      if (n > best) best = n
    }
  }
  return best
}

function tagsOf(line) {
  const tags = []
  for (const [word, tag] of MOTIF_WORDS) {
    if (line.includes(word) && !tags.includes(tag)) tags.push(tag)
  }
  return tags
}

function hotTags(recent, given) {
  const tags = []
  for (const tag of given) {
    if (typeof tag === 'string' && tag && !tags.includes(tag)) tags.push(tag)
  }
  for (const line of recent) {
    for (const tag of tagsOf(line)) {
      if (!tags.includes(tag)) tags.push(tag)
    }
  }
  return tags
}

function helloOf(card) {
  const fact = card.facts.find((item) => item.startsWith('招呼：'))
  return fact ? fact.slice(3) : ''
}

function greetingMiss(text, card) {
  const hello = helloOf(card)
  if (!hello) return ''
  if (!text.startsWith(hello)) return `这句必须以下面这句开头，一个字都不要改：${hello}`
  if (card.facts.includes('第一次见面') && (!text.includes('甜美可爱的菠萝') || !text.includes('做朋友'))) {
    return '招呼后面要自我介绍：我是甜美可爱的菠萝，今天开始我们做朋友吧'
  }
  if (card.facts.includes('不是第一次见面') && !text.includes('又见面了')) {
    return '招呼后面要说：又见面了菠萝丁'
  }
  return ''
}

function tooClose(text, card) {
  const hello = helloOf(card)
  if (hello && text.startsWith(hello)) return false
  const recent = card.recent
  if (text.includes('小菠萝丁') && recent.some((old) => old.includes('小菠萝丁'))) return true
  if (recent.some((old) => text.slice(0, 4) && text.slice(0, 4) === old.slice(0, 4))) return true
  if (recent.some((old) => sharedRun(text, old) >= 8)) return true
  const hot = hotTags(recent, card.motifs)
  let hits = 0
  for (const tag of hot) {
    const words = MOTIF_WORDS.filter((pair) => pair[1] === tag).map((pair) => pair[0])
    if (words.some((word) => text.includes(word))) hits += 1
  }
  return hits >= 2
}

function userContent(card, rejected) {
  const hello = helloOf(card)
  const facts = card.facts.length ? card.facts.join('；') : '没有额外事实'
  const openers = card.openers.length ? card.openers.join('、') : '没有'
  const motifs = card.motifs.length ? card.motifs.join('、') : '没有'
  const recent = card.recent.length ? card.recent.map((line) => `- ${line}`).join('\n') : '- 没有'
  const dropped = rejected
    ? (hello && !card.recent.includes(rejected)
      ? `\n上一稿没用。${rejected}`
      : `\n上一稿丢掉了，因为和刚说过的太近：${rejected}\n换一个没写过的动作。`)
    : ''
  const lead = !hello
    ? ''
    : card.facts.includes('第一次见面')
      ? `这句是第一次见面的问候。开头必须是「${hello}」，紧接着自我介绍：我是甜美可爱的菠萝，今天开始我们做朋友吧。不要换词，不要先写风景。\n`
      : `这句是再次见面的问候。开头必须是「${hello}」，紧接着说：又见面了菠萝丁。不要换词，不要先写风景。\n`
  const angle = hello ? '先把招呼说完' : (card.angle || '看眼前的一样东西')
  return `${lead}要办到的事：${card.intent}
可以用的事实：${facts}
这一句的角度：${angle}
此刻：${card.scene || '眼下'}
不要用这些开头：${hello ? '没有' : openers}
不要再做这些事：${motifs}
刚说过：
${recent}
只说这一件。不要复述刚说过的比喻。${dropped}`
}

function ask(key, model, timeout, card, rejected) {
  return fetch(ENDPOINT, {
    method: 'POST',
    signal: AbortSignal.timeout(timeout),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: userContent(card, rejected) },
      ],
      thinking: { type: 'disabled' },
      max_tokens: 220,
      temperature: 0.95,
    }),
  })
}

async function draft(key, model, timeout, card, rejected) {
  const res = await ask(key, model, timeout, card, rejected)
  if (!res.ok) throw new Error('bad')
  const data = await res.json()
  return clean(data?.choices?.[0]?.message?.content)
}

function list(value, limit, each) {
  if (!Array.isArray(value)) return []
  return value.filter((item) => typeof item === 'string' && item).map((item) => item.slice(0, each)).slice(-limit)
}

function readCard(body) {
  const intent = typeof body?.intent === 'string' ? body.intent.slice(0, 80).trim() : ''
  return {
    intent,
    facts: list(body?.facts, 3, 48),
    angle: typeof body?.angle === 'string' ? body.angle.slice(0, 32).trim() : '',
    scene: typeof body?.scene === 'string' ? body.scene.slice(0, 24).trim() : '',
    openers: list(body?.openers, 8, 8),
    motifs: list(body?.motifs, 12, 8),
    recent: list(body?.recent, 8, 140),
  }
}

async function say(env, card) {
  const key = loadKey(env)
  if (!key || !card?.intent) return null
  const [first, firstWait] = MODELS[0]
  const [second, secondWait] = MODELS[1]
  try {
    const text = await draft(key, first, firstWait, card, '')
    const miss = text ? greetingMiss(text, card) : ''
    if (text && !miss && !tooClose(text, card)) return text
    const again = await draft(key, first, firstWait, card, miss || text || '')
    const missAgain = again ? greetingMiss(again, card) : ''
    if (again && !missAgain && !tooClose(again, card)) return again
    if (again && !missAgain) return again
    if (text && !miss) return text
    return null
  } catch {
    try {
      const text = await draft(key, second, secondWait, card, '')
      const miss = text ? greetingMiss(text, card) : '缺了招呼'
      if (text && !miss && !tooClose(text, card)) return text
      if (text && !miss) return text
      return null
    } catch {
      return null
    }
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...CORS },
  })
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return json({ ok: true })
    const url = new URL(request.url)
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '')) {
      return json({ ok: true, voice: loadKey(env) ? 'on' : 'off' })
    }
    if (request.method !== 'POST' || url.pathname !== '/api/say') return json({ text: null }, 404)
    let card
    try {
      card = readCard(await request.json())
    } catch {
      return json({ text: null })
    }
    return json({ text: await say(env, card) })
  },
}
