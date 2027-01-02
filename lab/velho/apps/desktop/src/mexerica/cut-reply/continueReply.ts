import { createContext } from 'react'

import { latestFailure } from '../../components/agent/panel/turnFailureActions.ts'

import type { Tab } from '../../components/agent/panel/model.ts'

/** The server's code for a reply the model stopped at its length limit (MEP-1781). */
export const REPLY_CUT = 'reply_cut'

type ContinueReply = { partId: string; send: () => unknown }

/** Continue on the cut reply that ends the conversation; null where the viewer may not write. */
export const ContinueReplyContext = createContext<ContinueReply | null>(null)

/** The message is the server's, in the person's language, and goes out as one they typed. */
export function continueReply(
  tab: Pick<Tab, 'messages' | 'readOnly' | 'streaming'> | null | undefined,
  send: (text: string) => unknown,
): ContinueReply | null {
  const cut = latestFailure(tab)

  if (!tab || tab.readOnly || tab.streaming || cut?.code !== REPLY_CUT || !cut.continueWith)
    return null
  const { continueWith, id } = cut

  return { partId: id, send: () => send(continueWith) }
}
