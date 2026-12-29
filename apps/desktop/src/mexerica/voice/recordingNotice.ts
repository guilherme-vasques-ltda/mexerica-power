// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toastManager } from '../../components/ui/toast'
import { keepDesktopOpen } from '../desktop-updates/restartActivity'

/**
 * Keeps `recording` only by the notice `show` makes, in memory, for one press: closing the notice or
 * the app, or `gone`, lets it go. No restart nobody asked for happens while it is kept.
 */
export function keepOnNotice<T>(
  recording: T | undefined,
  gone: AbortSignal | undefined,
  send: (recording: T) => void,
  show: (press: () => void) => string | undefined,
): void {
  let kept = recording
  let allowRestart: (() => void) | undefined
  const take = () => {
    const taken = kept

    kept = undefined
    allowRestart?.()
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
  if (kept) allowRestart = keepDesktopOpen()
  toastManager.update(notice, { onClose: take })
  gone?.addEventListener('abort', drop)
}
