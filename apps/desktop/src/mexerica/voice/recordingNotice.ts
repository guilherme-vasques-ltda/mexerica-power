// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toastManager } from '../../components/ui/toast'

/**
 * Keeps `recording` only by the notice `show` makes, in memory, for one press: closing the notice or
 * the app, or `gone`, lets it go.
 */
export function keepOnNotice<T>(
  recording: T | undefined,
  gone: AbortSignal | undefined,
  send: (recording: T) => void,
  show: (press: () => void) => string | undefined,
): void {
  let kept = recording
  const take = () => {
    const taken = kept

    kept = undefined
    gone?.removeEventListener('abort', drop)

    return taken
  }
  const notice = show(() => {
    const taken = take()

    if (taken) send(taken)
  })
  const drop = () => {
    if (notice) toastManager.close(notice)
  }

  if (!notice) return
  toastManager.update(notice, { onClose: take })
  gone?.addEventListener('abort', drop)
}
