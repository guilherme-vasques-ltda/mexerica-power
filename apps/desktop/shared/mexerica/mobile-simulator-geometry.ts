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

/** Where an `object-contain` picture really sits inside its element, letterbox removed. */
export function containedBox(
  boxW: number,
  boxH: number,
  pictureW: number,
  pictureH: number,
): { left: number; top: number; width: number; height: number } {
  if (boxW <= 0 || boxH <= 0 || pictureW <= 0 || pictureH <= 0)
    return { left: 0, top: 0, width: boxW, height: boxH }
  const scale = Math.min(boxW / pictureW, boxH / pictureH)
  const width = pictureW * scale
  const height = pictureH * scale

  return { left: (boxW - width) / 2, top: (boxH - height) / 2, width, height }
}
