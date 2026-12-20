// Mexerica (MEP-796): what the person does with a send refused because its computer went offline.
import { useRef, useState } from 'react'

import { t } from '../../../i18n'
import { toast } from '../../ui/toast'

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
  insert:
    ((text: string, filePaths?: string[], mentions?: AgentMessageMention[]) => void) | undefined,
): OfferedSendActions | undefined {
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const offered = tab?.computerWaitOffer

  if (!tab || !offered) return undefined
  const clear = () =>
    setTabs((tabs) =>
      tabs.map((t) => (t.id === tab.id ? { ...t, computerWaitOffer: undefined } : t)),
    )
  const { text, filePaths, turnKind, mentions } = offered

  function start() {
    if (pending.current) return false
    pending.current = true
    setBusy(true)

    return true
  }

  function done() {
    pending.current = false
    setBusy(false)
  }

  return {
    computerName: offered.offer.computerName ?? tab.runtimeLabel,
    busy,
    hold: () => {
      if (tab.runtimeId !== offered.offer.runtimeId) {
        toast.error(t('The target computer has changed.'))

        return
      }
      if (!start()) return
      const taken = send(
        text,
        filePaths,
        undefined,
        undefined,
        mentions,
        'computerWait',
        undefined,
        (ok) => {
          done()
          if (ok) clear()
        },
      )

      // Worktree IPC can refuse before the send starts.
      void Promise.resolve(taken).then((took) => {
        if (!took) done()
      }, done)
    },
    tryNormally: () => {
      if (!start()) return
      declineComputerWaitOffer(tab.sessionId)
      const refused = () => {
        forgetDeclinedOffer(tab.sessionId)
        done()
      }

      void Promise.resolve(send(text, filePaths, turnKind, undefined, mentions)).then((took) => {
        if (!took) return refused()
        clear()
        done()
      }, refused)
    },
    keepEditing: () => {
      if (!insert || pending.current) return
      insert(text, filePaths, mentions)
      clear()
    },
  }
}
