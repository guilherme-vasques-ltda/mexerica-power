import { toastManager } from '../components/ui/toast'

/** The error notice each action left on screen. Equal notices share one toast, so one id can repeat. */
const notices = new Map<string, string>()

function closeUnused(id: string | undefined) {
  if (id !== undefined && ![...notices.values()].includes(id)) toastManager.close(id)
}

/** Keeps the notice `toast.apiError` returned, in place of the one from the previous try. */
export function keepFailureNotice(action: string, id: string | undefined) {
  const previous = notices.get(action)

  if (id === undefined) notices.delete(action)
  else notices.set(action, id)
  closeUnused(previous)
}

/** The action worked: its old error notice leaves the screen. */
export const clearFailureNotice = (action: string) => keepFailureNotice(action, undefined)
