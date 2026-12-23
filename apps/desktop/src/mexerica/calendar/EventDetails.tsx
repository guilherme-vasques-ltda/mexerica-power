import { isAutomationEvent, isGoogleEvent, isLoopEvent, isOttoEvent } from './calendarData'
import { GoogleEventDetails } from './GoogleEventDetails'
import { LoopCheckDetails } from './LoopCheckDetails'
import { OccurrenceDetails } from './OccurrenceDetails'
import { OttoPostDetails } from './OttoPostDetails'
import { PersonalItemDetails } from './PersonalItemDetails'

import type { CalendarEvent } from './calendarData'
import type { PersonalTasks } from './personalClient'

/** The detail each kind of event opens on the grid. */
export function EventDetails({
  row,
  teamId,
  userId,
  timeZone,
  target,
  personalTasks,
  onOpenConversation,
  onDone,
}: {
  row: CalendarEvent
  teamId: string
  userId: string
  timeZone: string
  target?: { sessionId: string; title: string }
  personalTasks?: PersonalTasks
  onOpenConversation: (sessionId: string) => void
  onDone: () => void
}) {
  if (isAutomationEvent(row))
    return (
      <OccurrenceDetails
        row={row}
        teamId={teamId}
        timeZone={timeZone}
        target={target}
        onOpenConversation={onOpenConversation}
      />
    )
  if (isGoogleEvent(row))
    return <GoogleEventDetails row={row} teamId={teamId} timeZone={timeZone} onDone={onDone} />
  if (isOttoEvent(row)) return <OttoPostDetails row={row} timeZone={timeZone} />
  if (isLoopEvent(row))
    return (
      <LoopCheckDetails
        row={row}
        teamId={teamId}
        userId={userId}
        timeZone={timeZone}
        bot={target?.title}
        onOpenConversation={onOpenConversation}
        onDone={onDone}
      />
    )

  return (
    <PersonalItemDetails
      row={row}
      teamId={teamId}
      userId={userId}
      timeZone={timeZone}
      target={target}
      personalTasks={personalTasks}
      onOpenConversation={onOpenConversation}
    />
  )
}
