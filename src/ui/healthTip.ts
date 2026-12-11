// Greeting card above the pineapple. The header is the JianKang slice.
// Two tip dots sit at the bottom-left and step toward the pineapple.

const FONT = '"PingFang SC","PingFangSC-Regular","Hiragino Sans GB",sans-serif'

const CARD_W = 828
const HEADER_H = 72
const BODY_H = 248
const RADIUS = 38
const TEXT_X = 47.5
const TEXT_Y = 108
const LINE_H = 64
const TEXT_W = CARD_W - TEXT_X * 2
const BUTTON_H = 96
const BUTTON_GAP = 24
const WIN_W = 870
const BOTTOM = 324
const SHIFT_X = -7
const DOT_BIG = 36
const DOT_SMALL = 24
/** Smaller dot steps this far from the bigger one, toward the pineapple and down. */
const DOT_DX = 30
const DOT_DY = 48
/** Empty dialog bottom left of the bigger dot. */
const DOT_INSET = 72
/** Air between the lower dot and the leaves, so the card does not sit on them. */
const LEAF_GAP = 48
const MARGIN = 24

const ART = [
  '/ui/health/tip_bg1.png',
  '/ui/health/tip_icon.png',
  '/ui/health/tip_dian.png',
]

type Art = (src: string) => HTMLImageElement | null

export function warmHealthTip(art: Art): void {
  for (const src of ART) art(src)
}

export interface TipButton {
  id: string
  label: string
}

export function drawHealthTip(
  ctx: CanvasRenderingContext2D,
  pw: number,
  ph: number,
  art: Art,
  text: string,
  alpha: number,
  buttons: TipButton[] | null,
  /** Crown on screen. The card sits above it; the tail aims this way. */
  crown: { x: number; y: number } | null,
  hit: (id: string, x: number, y: number, w: number, h: number) => void,
): void {
  if (alpha <= 0) return
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.font = `400 42px ${FONT}`
  const lines = wrapLines(ctx, text, TEXT_W)
  const choice = buttons && buttons.length > 0
  const buttonBlock = choice ? BUTTON_H + 28 : 0
  const bodyH = Math.max(BODY_H, TEXT_Y - HEADER_H + lines.length * LINE_H + 36 + buttonBlock)
  const winH = HEADER_H + bodyH
  const tail = DOT_DY + DOT_SMALL
  const place = placeCard(pw, ph, winH, alpha, crown)
  hit('card', place.x, place.y, CARD_W, winH + tail)

  blit(ctx, art, ART[0], place.x, place.y, CARD_W, HEADER_H, 0.9)
  roundBottom(ctx, place.x, place.y + HEADER_H, CARD_W, bodyH, RADIUS)
  ctx.fillStyle = 'rgba(0,0,0,0.8)'
  ctx.fill()
  blit(ctx, art, ART[1], place.x + 48, place.y + 18, 42, 42)
  const bodyBottom = place.y + winH
  const tailDots = leftTail(place.x, crown?.x ?? null)
  blit(ctx, art, ART[2], tailDots.bigX, bodyBottom, DOT_BIG, DOT_BIG)
  blit(ctx, art, ART[2], tailDots.smallX, bodyBottom + DOT_DY, DOT_SMALL, DOT_SMALL)

  ctx.fillStyle = '#fff'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `400 36px ${FONT}`
  ctx.fillText('波萝', place.x + 102, place.y + 39)
  ctx.textBaseline = 'top'
  ctx.font = `400 42px ${FONT}`
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], place.x + TEXT_X, place.y + TEXT_Y + i * LINE_H)
  if (choice && buttons) {
    const count = buttons.length
    const gap = BUTTON_GAP
    const bw = (CARD_W - TEXT_X * 2 - gap * (count - 1)) / count
    const by = place.y + HEADER_H + bodyH - 36 - BUTTON_H
    buttons.forEach((button, i) => {
      const bx = place.x + TEXT_X + i * (bw + gap)
      const confirm = i === count - 1
      roundRect(ctx, bx, by, bw, BUTTON_H, BUTTON_H / 2)
      ctx.fillStyle = confirm ? '#00A375' : 'rgba(255,255,255,0.16)'
      ctx.fill()
      ctx.fillStyle = '#fff'
      ctx.font = `600 40px ${FONT}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(button.label, bx + bw / 2, by + BUTTON_H / 2)
      hit(button.id, bx, by, bw, BUTTON_H)
    })
  }
  ctx.restore()
}

/** Bigger dot sits in from the bottom-left, so a stretch of the card bottom stays clear. */
function leftTail(cardX: number, crownX: number | null): { bigX: number; smallX: number } {
  const bigX = cardX + DOT_INSET
  const toward = crownX == null || crownX >= bigX + DOT_BIG ? 1 : -1
  return { bigX, smallX: Math.max(bigX, bigX + toward * DOT_DX) }
}

function placeCard(
  pw: number,
  ph: number,
  winH: number,
  alpha: number,
  crown: { x: number; y: number } | null,
): { x: number; y: number } {
  if (!crown) {
    return {
      x: (pw - WIN_W) / 2 + SHIFT_X,
      y: ph - BOTTOM - winH + (1 - alpha) * 36,
    }
  }
  const x = Math.max(MARGIN, Math.min(pw - CARD_W - MARGIN, crown.x - CARD_W / 2))
  const y = crown.y - (DOT_DY + DOT_SMALL + LEAF_GAP) - winH + (1 - alpha) * 28
  return { x, y: Math.max(MARGIN, y) }
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const char of text) {
    const next = line + char
    if (line && ctx.measureText(next).width > maxW) {
      lines.push(line)
      line = char
    } else {
      line = next
    }
  }
  if (line) lines.push(line)
  return lines
}

function blit(
  ctx: CanvasRenderingContext2D,
  art: Art,
  src: string,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha = 1,
): void {
  const image = art(src)
  if (!image) return
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.drawImage(image, x, y, w, h)
  ctx.restore()
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function roundBottom(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.closePath()
}
