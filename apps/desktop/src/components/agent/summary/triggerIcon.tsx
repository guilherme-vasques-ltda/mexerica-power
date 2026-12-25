// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlarmClock, CalendarDays, Mail, MapPin } from 'lucide-react'

import type { AgentTriggerComposio } from '../../../api/agent-trigger-types'

/** The mark beside a Trigger: a letter for email, a calendar for calendar events, a pin for a place, a clock otherwise. */
export function TriggerIcon({
  trigger,
  className,
}: {
  trigger: { triggerType?: string; composio?: AgentTriggerComposio }
  className?: string
}) {
  const event = trigger.triggerType === 'composio' ? (trigger.composio?.event ?? '') : ''

  if (event.startsWith('gmail.'))
    return <Mail aria-hidden strokeWidth={1.75} className={className} />
  if (event.startsWith('google-calendar.'))
    return <CalendarDays aria-hidden strokeWidth={1.75} className={className} />

  if (trigger.triggerType === 'place')
    return <MapPin aria-hidden strokeWidth={1.75} className={className} />

  return <AlarmClock aria-hidden strokeWidth={1.75} className={className} />
}
