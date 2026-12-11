/** Flat grass of the campfire diorama. Stones, the fire, and the lip are closed. */
const MIN_X = -6.464586
const MIN_Z = -6.258979
const STEP_X = 0.179205
const STEP_Z = 0.176309
const N = 72
const PACKED = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAAAAAAACADwAAAAAAAACADwAAAAAAAACADwAAAAAAAACADwAAAAAAAACADwAAAAAAAACBCQAAAAAAAMDnAAAAAAAAAOD/AAAAAAAAAPD/AAAAAAAAAPD/AAAAAAAAAPj/BwAAAAAAAPz/BwAAAAAAAP7/BwAAAAAAAP7/BwAAAAAAAP//BwAAAAAAAP//BwAAAAAAgP//BwAAAAAAgP//BwAAAAAAwP//BwAAAAAAwP//BwAAAAAA4P//BwAAAAAA4P9/AAAAAAAA4P9/AAAAAAAA4P8xAAAAAAAA8P8gAAAAAAAA8P9gAAAAAAAA8P/wCAAAAAAA8P/7DwAAAAAA8P//HwAAAAAA8P//HwAAAAAA8P//PwAAAAAA8P//SQAAAAAA8P//CAAAAAAA8P//iAAAAAAA8P//3QEAAAAA8P///wEAAAAA8P//HwMAAAAA8P//HwcAAAAA4P//HwMAAAAA4P//nwEAAAAA4P///0EAAAAA4P///0MAAAAAwP/P/z8AAAAAwP+H/z8AAAAAgP8H+D8AAAAAgP8P8D8AAAAAAP8f4H8AAAAAAP8f4P8MAAAAAP4f4P8PAAAAAP4fYPAPAAAAAPw/cOAPAAAAAPh/POADAAAAAPD/P+ABAAAAAPD/P+AAAAAAAOD/f+AAAAAAAMD///AAAAAAAAD///8BAAAAAAD+//8DAAAAAAD8//8PAAAAAADw//8fAAAAAADg//8fAAAAAACA//8fAAAAAAAA/P8fAAAAAAAA4P8PAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
const bits = decode(PACKED)

function decode(src: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  const out: number[] = []
  let buf = 0
  let n = 0
  for (let i = 0; i < src.length; i++) {
    if (src.charCodeAt(i) === 61) break
    const v = alphabet.indexOf(src[i])
    if (v < 0) continue
    buf = (buf << 6) | v
    n += 6
    if (n >= 8) {
      n -= 8
      out.push((buf >> n) & 255)
    }
  }
  return Uint8Array.from(out)
}

/** True when the pineapple can stand here: grass, clear of stones and the fire. */
export function onMeadow(x: number, z: number): boolean {
  const u = Math.round((x - MIN_X) / STEP_X)
  const v = Math.round((z - MIN_Z) / STEP_Z)
  if (u < 0 || v < 0 || u >= N || v >= N) return false
  const k = v * N + u
  return (bits[k >> 3] & (1 << (k & 7))) !== 0
}
