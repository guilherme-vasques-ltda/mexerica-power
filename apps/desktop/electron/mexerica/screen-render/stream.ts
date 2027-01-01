// The tunnel's `render` stream: one screen in, its PNG out. Nothing is written to disk.
import { LocalStream } from '../../main/local-runtime/local-stream.ts'

import type { LocalRuntimeTunnelStatus } from '../../main/local-runtime/tunnel-protocol.ts'
import type { ScreenWarning } from './checks.ts'

export type Screen = { html: string; width: number; height: number }
export type DrawnScreen = { png: Buffer; preview: Buffer; warnings: ScreenWarning[] }
export type Draw = (screen: Screen) => Promise<DrawnScreen>

/** The sizes the tool offers, the only ones drawn. */
const SIZES = new Set(['1080x1350', '1080x1920', '1080x1080', '1280x720'])
/** A request and its answer each fit one 8 MB tunnel frame; the PNG goes in base64. */
const MAX_MESSAGE = 8 * 1024 * 1024
const MAX_PNG = 5.5 * 1024 * 1024
const MAX_AT_ONCE = 2

let drawing = 0

/** Announces the stream, so the server only ever asks a computer that has it. */
export const withScreenRender =
  (status: () => LocalRuntimeTunnelStatus) => (): LocalRuntimeTunnelStatus => ({
    ...status(),
    screenRender: true,
  })

function screenOf(input: string): Screen | null {
  try {
    const { t, html, width, height } = JSON.parse(input) as Partial<Screen> & { t?: unknown }

    return t === 'render' &&
      typeof html === 'string' &&
      SIZES.has(`${String(width)}x${String(height)}`)
      ? { html, width: width!, height: height! }
      : null
  } catch {
    return null
  }
}

export class ScreenRenderStream extends LocalStream {
  private started = false
  private readonly draw: Draw

  constructor(draw: Draw) {
    super()
    this.draw = draw
  }

  send(input: string): void {
    if (this.readyState !== 1 || this.started) return
    const screen = input.length > MAX_MESSAGE ? null : screenOf(input)

    if (!screen) return this.answer({ error: 'invalid' })
    this.started = true
    if (drawing >= MAX_AT_ONCE) return this.answer({ error: 'busy' })
    drawing++
    void this.draw(screen)
      .then(
        ({ png, preview, warnings }) =>
          png.length > MAX_PNG
            ? this.answer({ error: 'too_large' })
            : this.answer({
                png: png.toString('base64'),
                preview: preview.toString('base64'),
                warnings,
              }),
        (error: unknown) =>
          this.answer({
            error: error instanceof Error && error.message === 'timeout' ? 'timeout' : 'failed',
          }),
      )
      .finally(() => {
        drawing--
      })
  }

  private answer(result: Record<string, unknown>) {
    if (this.readyState !== 1) return
    this.emit('message', { data: JSON.stringify({ t: 'result', ...result }) })
    this.close()
  }
}
