import { errorMessage } from './constants'

import type { BindingShare } from '../../lib/bindingShare'
import type { BindState } from './use-bind-state'

export type SubmitEnv = {
  teamId: string
  onBound: () => void
  onClose: () => void
  /** Who the member chose to share the connection with; absent keeps the team default. */
  share?: BindingShare
}

/** Sends a validated form: on success it clears and closes the dialog, on failure it reports. */
export async function runBind(
  st: BindState,
  env: SubmitEnv,
  bind: () => Promise<unknown>,
  onError: (e: unknown) => void = (e) => st.setError(errorMessage(e)),
) {
  st.setSubmitting(true)
  try {
    await bind()
    st.reset()
    env.onBound()
    env.onClose()
  } catch (e) {
    onError(e)
    st.setSubmitting(false)
  }
}
