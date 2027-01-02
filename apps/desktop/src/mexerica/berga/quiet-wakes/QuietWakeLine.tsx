import { toolAnchorIds } from '../../../components/agent/panel/chatTarget'
import { CollapsedWorkView } from '../../../components/agent/panel/partChrome'
import { t } from '../../../i18n'

import type { Message } from '../../../components/agent/panel/model'
import type { QuietGroup } from './quietWakes'
import type { ReactNode } from 'react'

/** Berga's background wakes as one line, opened to read every one. */
export function QuietWakeLine({
  group: { messages, count },
  children,
}: {
  group: QuietGroup
  children: (message: Message) => ReactNode
}) {
  return (
    <CollapsedWorkView
      seconds={null}
      label={
        count > 1 ? t('Berga in the background · {count}', { count }) : t('Berga in the background')
      }
      messageIds={messages.map((message) => message.id)}
      toolCallIds={toolAnchorIds(messages.flatMap((message) => message.parts))}
    >
      {() => messages.map(children)}
    </CollapsedWorkView>
  )
}
