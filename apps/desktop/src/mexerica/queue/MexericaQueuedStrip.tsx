import { QueuedStrip } from '../../components/agent/panel/QueuedStrip'
import { t } from '../../i18n'

import { heldInFull } from './held'
import { useQueueCapabilities } from './state'

import type { ComponentProps } from 'react'

type StripProps = ComponentProps<typeof QueuedStrip>

/**
 * The queue strip with what the server announces (MEP-162): with sends queued
 * first, Send now steers into the running turn and says it may interrupt the
 * tool. Without it this is the inherited strip, unchanged.
 */
export function MexericaQueuedStrip({
  sessionId,
  teamId: _teamId,
  ...props
}: StripProps & { sessionId: string | undefined; teamId: string | undefined }) {
  const capabilities = useQueueCapabilities()

  if (!capabilities.queueFirst || !sessionId) return <QueuedStrip {...props} />

  return (
    <QueuedStrip
      {...props}
      canSteerItem={heldInFull}
      steerLabel={t('Send now: it enters the running turn and may interrupt the tool in progress')}
    />
  )
}
