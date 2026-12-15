// Mexerica (MEP-796): what the person does with a send refused because its computer went offline.
import { useState } from 'react'

import {
  declineComputerWaitOffer,
  forgetDeclinedOffer,
} from '../../../mexerica/computer-wait/sendFields'

import type { Tab } from './model'
import type { ComposerSendMode } from './composerMentionChips'
import type { OfferedSendActions } from '../../../mexerica/computer-wait/ComputerWaitOfferCard'
import type { AgentMessageMention } from '../../../api/agent-types'
import type { Dispatch, SetStateAction } from 'react'

type Send = (
  text: string,
  filePaths?: string[],
  turnKind?: Tab['messages'][number]['turnKind'],
  questionId?: string,
  mentions?: AgentMessageMention[],
  mode?: ComposerSendMode,
  handoff?: undefined,
  completeWait?: (accepted: boolean) => void,
) => boolean | Promise<boolean>

/** The offer card's actions for the open conversation, or nothing when it has no offer. */
export function useOfferedSend(
  tab: Tab | null,
  setTabs: Dispatch<SetStateAction<Tab[]>>,
  send: Send,
  insert: ((text: string, filePaths?: string[]) => void) | undefined,
): OfferedSendActions | undefined {
  const [busy, setBusy] = useState(false)
  const offered = tab?.computerWaitOffer

  if (!tab || !offered) return undefined
  const clear = () =>
    setTabs((tabs) =>
      tabs.map((t) => (t.id === tab.id ? { ...t, computerWaitOffer: undefined } : t)),
    )
  const { text, filePaths, turnKind, mentions } = offered

  return {
    computerName: offered.offer.computerName ?? tab.runtimeLabel,
    busy,
    // The same text and files, held now; the card stays until the server accepts the hold.
    hold: () => {
      setBusy(true)
      const taken = send(
        text,
        filePaths,
        undefined,
        undefined,
        mentions,
        'computerWait',
        undefined,
        (ok) => {
          setBusy(false)
          if (ok) clear()
        },
      )

      // A conversation in a worktree answers after checking it is still there (MEP-788).
      void Promise.resolve(taken).then((took) => {
        if (!took) setBusy(false)
      })
    },
    tryNormally: () => {
      declineComputerWaitOffer(tab.sessionId)
      void Promise.resolve(send(text, filePaths, turnKind, undefined, mentions)).then((took) => {
        if (took) clear()
        else forgetDeclinedOffer(tab.sessionId)
      })
    },
    keepEditing: () => {
      if (!insert) return
      insert(text, filePaths)
      clear()
    },
  }
}
