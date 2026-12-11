import { Builder, hash, KIND_RAIN, type MeshData, type RGB } from './mesh'
import type { WorldMeshes } from './world'

const MAGIC = 0x504d4143

/** Campfire diorama exported from campfire_pixelart_exploration.blend. */
export function worldFromCampfire(buffer: ArrayBuffer): WorldMeshes {
  const view = new DataView(buffer)
  if (view.byteLength < 12 || view.getUint32(0, true) !== MAGIC) throw new Error('campfire')
  if (view.getUint32(4, true) !== 1) throw new Error('campfire')
  const count = view.getUint32(8, true)
  let offset = 12
  const pieces: MeshData[] = []
  for (let mesh = 0; mesh < count; mesh++) {
    const verts = view.getUint32(offset, true)
    const indexCount = view.getUint32(offset + 4, true)
    const flags = view.getUint32(offset + 8, true)
    offset += 12
    const interleaved = new Float32Array(verts * 12)
    for (let i = 0; i < interleaved.length; i++) {
      interleaved[i] = view.getFloat32(offset, true)
      offset += 4
    }
    const indices = new Uint16Array(indexCount)
    for (let i = 0; i < indexCount; i++) {
      indices[i] = view.getUint16(offset, true)
      offset += 2
    }
    if (indexCount & 1) offset += 2
    if (verts < 3 || indexCount < 3) continue
    pieces.push({
      interleaved,
      indices,
      receiveShadow: false,
      doubleSided: (flags & 1) !== 0,
    })
  }
  return { pieces, rain: campRain(), scene: 'meadow' }
}

/** Streaks follow the camera. A smaller field than the meadow, enough for this island. */
function campRain(): MeshData {
  const b = new Builder()
  const tint: RGB = [0.62, 0.72, 0.86]
  const span = 12
  const column = 16
  const nx = 10
  const nz = 8
  for (let layer = 0; layer < 2; layer++) {
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const jx = (hash(ix + layer * 17, iz + 3) - 0.5) * (span / nx)
        const jz = (hash(iz + layer * 9, ix + 5) - 0.5) * (span / nz)
        const x = (ix + 0.5) / nx * span - span / 2 + jx
        const z = (iz + 0.5) / nz * span - span / 2 + jz
        const head = hash(ix + layer * 13, iz + 8) * column
        const len = 0.7 + hash(ix + 2, iz + layer) * 0.55
        const halfW = 0.014 + hash(layer, ix + iz) * 0.01
        const rank = hash(ix * 5 + layer, iz * 7 + 4)
        const corners: Array<[number, number]> = [[-halfW, 0], [halfW, 0], [halfW, -len], [-halfW, -len]]
        const ids = corners.map(([dx, dy]) => b.vertex(x, head, z, dx, dy, 1, tint, KIND_RAIN, rank, head / column))
        b.tri(ids[0], ids[1], ids[2])
        b.tri(ids[0], ids[2], ids[3])
      }
    }
  }
  const splash: RGB = [0.86, 0.92, 1]
  for (let iz = 0; iz < 4; iz++) {
    for (let ix = 0; ix < 4; ix++) {
      const x = (ix + 0.5) / 4 * span - span / 2
      const z = (iz + 0.5) / 4 * span - span / 2
      const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      const ids = corners.map(([cx, cz]) => b.vertex(x, -1, z, cx, cz, 1, splash, 3.2, hash(ix + 3, iz + 9), hash(ix * 3, iz + 4)))
      b.tri(ids[0], ids[1], ids[2])
      b.tri(ids[0], ids[2], ids[3])
    }
  }
  const mesh = b.finish(false, true)
  mesh.blended = true
  mesh.doubleSided = true
  return mesh
}
