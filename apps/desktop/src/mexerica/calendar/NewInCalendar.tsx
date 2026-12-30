import { CalendarClock, CalendarPlus, Plus } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../../components/ui/menu'
import { locale, t } from '../../i18n'
import { formatEventTime } from '../../views/triggers/calendar/model'

import { activeGoogleAccounts } from './calendarGoogle'
import { dedupeKeys, slotCron, slotStart } from './newAutomation'
import { NewAutomationDialog } from './NewAutomationDialog'
import { NewGoogleEvent } from './NewGoogleEvent'
import { readyRoutines, routineConversations } from './readyRoutines'

import type { GoogleCalendarState } from '../../../shared/mexerica/google-calendar'
import type { PickedSlot } from './CalendarSlots'
import type { SlotRepeat } from './newAutomation'
import type { ReadyRoutine, RoutineConversation } from './readyRoutines'

const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' })
const MORNING = '0 9 * * *'

/**
 * Everything the calendar creates: the header buttons, and the menu of an empty time, which says
 * what it will be before anything opens. Nothing is made until the form is saved.
 */
export function NewInCalendar({
  teamId,
  day,
  google,
  conversations,
  picked,
}: {
  teamId: string
  day: Date
  google: GoogleCalendarState | null
  conversations: RoutineConversation[]
  picked?: PickedSlot
}) {
  const [closed, setClosed] = useState<PickedSlot>()
  const [expression, setExpression] = useState<string>()
  const [eventStart, setEventStart] = useState<Date>()
  const [routine, setRoutine] = useState<ReadyRoutine>()
  const [routineKeyOf, setRoutineKeyOf] = useState(dedupeKeys)
  const slot = picked?.slot
  const repeats: { repeat: SlotRepeat; label: string }[] = slot
    ? [
        { repeat: 'week', label: `${t('Every week')} · ${weekday.format(slot.day)}` },
        { repeat: 'weekdays', label: t('Weekdays') },
        { repeat: 'day', label: t('Every day') },
      ]
    : []

  return (
    <>
      <Button size="sm" onClick={() => setExpression(MORNING)}>
        <Plus aria-hidden className="size-3.5" />
        {t('New automation')}
      </Button>
      <Menu>
        <MenuTrigger render={<Button size="sm" variant="secondary" />}>
          {t('Use a ready-made routine')}
        </MenuTrigger>
        <MenuContent>
          {readyRoutines().map((model) => (
            <MenuItem key={model.key} onClick={() => setRoutine(model)}>
              {model.name}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <NewGoogleEvent
        teamId={teamId}
        day={day}
        state={google}
        start={eventStart}
        onStart={setEventStart}
      />
      <Menu open={picked !== undefined && picked !== closed} onOpenChange={() => setClosed(picked)}>
        <MenuContent anchor={picked?.element} finalFocus={() => picked?.element ?? true}>
          {slot && (
            <MenuGroup>
              <MenuGroupLabel>
                {t('New automation')} · {formatEventTime(slotStart(slot))}
              </MenuGroupLabel>
              {repeats.map(({ repeat, label }) => (
                <MenuItem
                  key={repeat}
                  icon={<CalendarClock aria-hidden />}
                  onClick={() => setExpression(slotCron(slot, repeat))}
                >
                  {label}
                </MenuItem>
              ))}
            </MenuGroup>
          )}
          {slot && activeGoogleAccounts(google).length > 0 && (
            <>
              <MenuSeparator />
              <MenuItem
                icon={<CalendarPlus aria-hidden />}
                onClick={() => setEventStart(slotStart(slot))}
              >
                {t('New event')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {routine && (
        <NewAutomationDialog
          teamId={teamId}
          expression={routine.expression}
          conversations={routineConversations(conversations, teamId)}
          routine={{
            ...routine,
            keyOf: routineKeyOf,
            onSaved: () => setRoutineKeyOf(() => dedupeKeys()),
          }}
          onClose={() => setRoutine(undefined)}
        />
      )}
      {expression !== undefined && (
        <NewAutomationDialog
          teamId={teamId}
          expression={expression}
          conversations={conversations}
          onClose={() => setExpression(undefined)}
        />
      )}
    </>
  )
}
