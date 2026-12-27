import type { Production } from '../productionTypes.ts'
import type { Cut } from './cut'

// Both versions can seek the very same video element. Capture them in order,
// then commit the composite once, so neither a partial nor a stale pair flashes.
export async function drawOverlay(
  cut: Pick<Cut, 'drawFrame'>,
  screen: HTMLCanvasElement,
  at: number,
  [plan, other]: [Production, Production],
  signal: AbortSignal,
) {
  const a = screen.cloneNode(false) as HTMLCanvasElement
  const b = screen.cloneNode(false) as HTMLCanvasElement

  await cut.drawFrame(a, at, plan, signal)
  signal.throwIfAborted()
  await cut.drawFrame(b, at, other, signal)
  signal.throwIfAborted()

  const ctx = screen.getContext('2d')

  if (!ctx) throw new Error('Canvas unavailable')
  ctx.save()
  ctx.resetTransform()
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(a, 0, 0)
  ctx.globalAlpha = 0.5
  ctx.drawImage(b, 0, 0)
  ctx.restore()
}
