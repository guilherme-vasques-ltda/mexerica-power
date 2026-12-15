import { QueuedStrip } from '../../components/agent/panel/QueuedStrip'
import { t } from '../../i18n'

import { heldInFull } from './held'
import { useQueueCapabilities } from './state'
import { useQueueReorder } from './useQueueReorder'

import type { ComponentProps } from 'react'

type StripProps = ComponentProps<typeof QueuedStrip>

/**
 * The queue strip with what the server announces (MEP-162): with sends queued
 * first, Send now steers into the running turn and says it may interrupt the
 * tool; with reordering, this person's messages can be dragged. Without them
 * this is the inherited strip, unchanged.
 */
export function MexericaQueuedStrip({
  sessionId,
  teamId,
  ...props
}: StripProps & { sessionId: string | undefined; teamId: string | undefined }) {
  const capabilities = useQueueCapabilities()
  const reorder = useQueueReorder(props.items, sessionId, teamId, capabilities.reorder)

  if (!sessionId) return <QueuedStrip {...props} />

  return (
    <QueuedStrip
      {...props}
      {...((capabilities.queueFirst || capabilities.reorder) && { canSteerItem: heldInFull })}
      {...(capabilities.queueFirst && {
        steerLabel: t(
          'Send now: it enters the running turn and may interrupt the tool in progress',
        ),
      })}
      items={reorder.items}
      itemProps={reorder.itemProps}
      onPromote={capabilities.computerWait ? props.onPromote : undefined}
    />
  )
}
