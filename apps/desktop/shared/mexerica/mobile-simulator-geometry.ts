// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MobileSimulatorFailure } from './mobile-simulator.ts'

import type { MobileSimulatorRotation } from './mobile-simulator.ts'

export function mapPoint(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number,
  deviceW: number,
  deviceH: number,
  rotation: MobileSimulatorRotation,
): { x: number; y: number } {
  const values = [viewX, viewY, viewW, viewH, deviceW, deviceH]

  if (values.some((value) => !Number.isFinite(value)))
    throw new MobileSimulatorFailure('invalid-input')
  if (viewW <= 0 || viewH <= 0 || deviceW <= 0 || deviceH <= 0)
    throw new MobileSimulatorFailure('invalid-input')
  if (rotation !== 'portrait' && rotation !== 'landscape')
    throw new MobileSimulatorFailure('invalid-input')
  const targetW = rotation === 'landscape' ? deviceH : deviceW
  const targetH = rotation === 'landscape' ? deviceW : deviceH
  const scaleX = targetW / viewW
  const scaleY = targetH / viewH
  const x = Math.min(targetW - 1, Math.max(0, Math.round(viewX * scaleX)))
  const y = Math.min(targetH - 1, Math.max(0, Math.round(viewY * scaleY)))

  return { x, y }
}
