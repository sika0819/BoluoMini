/**
 * Walk the campfire grass. Feet follow the ground.
 * Stones, the fire, and the lip of the island stop the step.
 */
import { sampleHeight } from './campfire-height'
import type { SceneKind } from './island'
import { onMeadow } from './walk-mask'

export const EYE_HEIGHT = 1.7
/** The diorama is a few metres across, so the old meadow jog would cross it at once. */
export const MOVE_SPEED = 1.8
export const STICK_YAW_SPEED = 45

export interface Solid {
  x: number
  z: number
  hx: number
  hz: number
  ax: number
  az: number
  bx: number
  bz: number
  round: boolean
}

export function footY(lx: number, lz: number): number {
  return sampleHeight(lx, lz)
}

export function canOccupy(lx: number, lz: number, _fromX = lx, _fromZ = lz, _solids: Solid[] = []): boolean {
  return onMeadow(lx, lz)
}

export function buildSolids(_scene: SceneKind | string): Solid[] {
  return []
}

export function tryMove(x: number, z: number, nx: number, nz: number, solids: Solid[]): { x: number; z: number } {
  if (!canOccupy(nx, nz, x, z, solids)) return { x, z }
  return { x: nx, z: nz }
}
