// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { captureMain } from '../analytics'

// Wraps a privileged operation so usage data can record its outcome from the main
// process (which, unlike the renderer, knows whether the action succeeded).
// Emits `${event}` with ok:true on success, ok:false + error on failure, then
// rethrows so the renderer still sees the original result/error.
export async function withCapture<T>(
  event: string,
  op: () => Promise<T>,
  props?: Record<string, unknown>,
): Promise<T> {
  const startedAt = Date.now()

  try {
    const result = await op()

    captureMain(event, { ...props, ok: true, duration_ms: Date.now() - startedAt })

    return result
  } catch (err) {
    captureMain(event, {
      ...props,
      ok: false,
      duration_ms: Date.now() - startedAt,
    })
    throw err
  }
}
