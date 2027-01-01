// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Activity, useMemo } from 'react'

import { useHideAgainOnChange } from '../../../mexerica/broadcast-mode/privateMediaStore'

import { hidingRetracted } from './composerRecall'
import { Conversation } from './Conversation'

import type { ConversationProps } from './conversationProps'
import type { Tab } from './model'

/** Keep hidden conversations mounted so switching back preserves the transcript. */
export function RetainedConversations({
  tabs,
  shown,
  visible,
  composer,
  onLoadEarlier,
  ...props
}: Omit<ConversationProps, 'tab' | 'onLoadEarlier'> & {
  tabs: Tab[]
  shown: Tab | null
  onLoadEarlier: (tabId: string) => void
}) {
  return tabs.map((tab) => (
    <Activity key={tab.id} mode={tab === shown ? 'visible' : 'hidden'}>
      <RetainedConversation
        {...props}
        tab={tab}
        visible={visible && tab === shown}
        composer={tab === shown ? composer : null}
        onLoadEarlier={() => onLoadEarlier(tab.id)}
      />
    </Activity>
  ))
}

/** A kept chat as it shows: without the message being taken back. */
function RetainedConversation({ tab, ...props }: ConversationProps) {
  const shown = useMemo(() => hidingRetracted(tab), [tab])

  // A conversation that leaves the screen has its effects cleaned up, which covers media again.
  useHideAgainOnChange(props.teamId, tab.id)

  return <Conversation tab={shown} {...props} />
}
