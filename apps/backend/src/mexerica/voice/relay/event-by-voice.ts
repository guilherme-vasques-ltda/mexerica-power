import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'
import { bergaRequests } from '@/mexerica/berga/dispatch-store'
import { agentCalendarEnabled } from '@/mexerica/google-calendar/agent-auth'
import { createEventFor } from '@/mexerica/google-calendar/event-changes'
import { accountsOf, allowBot, calendarsOfAccount } from '@/mexerica/google-calendar/events-model'
import { currentEntry } from '@/mexerica/official-mcp/membership'
import { turnOnlyReads } from '@/mexerica/plugins/turn-guard'

import { mongoDelegateStore } from './berga-delegate-store'
import { bergaActsByVoice, bergaActsFor, EVENT_BY_VOICE } from './berga-delegate-voice'
import { bergaDriveLive, mongoBergaDriveStore } from './berga-drive'
import { eventReading, simpleEvent } from './event-input'
import { CARD_INTRO, REDACTED_MAX } from './redact'
import { CONFIRM_LOOK_MS, CONFIRM_WAIT_MS, confirmByVoice } from './voice-confirm'

import type { BergaDriveStore } from './berga-drive'
import type { SimpleEvent } from './event-input'
import type { ConfirmDeps } from './voice-confirm'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'
import type { CalendarView, Owner } from '@/mexerica/google-calendar/events-model'

/**
 * The one thing a Bot may do, by voice, in a step the Berga forwarded to it in a live call: create
 * one simple event on the person's own calendar, after the person says a plain yes to that event.
 *
 * The calendar's own rule stays as it is (google-calendar/direct-chat.ts): a Bot uses the calendar
 * only when the person types the request in their direct chat with it, and this turn is not that.
 * So the calendar's tool is not reached here. This is a path of its own, with every condition of
 * its own, for creating and nothing else; reading, changing and deleting stay refused in the step.
 *
 * It holds only in the Task of a running step of a request confirmed aloud, while the permission
 * given before the drive is still that call's, in force, for that Bot and for events. The event has
 * to be simple (event-input.ts), and it goes to the one calendar that is the person's own and that
 * the Bot may write to: none, more than one, or any doubt, and it is for the app. The model never
 * says where it goes, and nothing of the calendar is read to choose.
 *
 * The yes is a new one, for this event: the server writes what the call reads, the same rules
 * decide the answer and it is used once (voice-confirm.ts), within the few a call may confirm.
 * What is created is what was read, kept from before the yes. A step sets out to create one event
 * and no more: if what happened cannot be told, it is not tried again and nothing is said done.
 */

const REFUSED =
  'Not created. By voice only one simple event can be created (a short title, a start and an end on the same day with its timeZone, or one whole day), on the owner’s own calendar, after the owner says yes. Do not try again or another way: tell the owner to do this in the app.'
const UNSURE =
  'It cannot be told whether the event was created. Do not create it again and do not say it was created: tell the owner to check their calendar in the app.'
const CALENDAR_NAME_MAX = 30

type Target = { accountId: string; calendarId: string; name: string }
type VoiceStep = {
  requestId: string
  index: number
  botId: string
  teamId: string
  callId: string
  /** The Berga's own conversation, which the call is with. */
  originSessionId: string
  used: boolean
}

export type EventDeps = ConfirmDeps & {
  store: BergaDriveStore
  /** Whether the turn may only read and reply; what cannot be told counts as that. */
  onlyReads: (ctx: Ctx) => Promise<boolean>
  /** The running step of a request confirmed aloud that this Task is, born held under its Bot. */
  step: (userId: string, taskId: string) => Promise<VoiceStep | null>
  /** The person's current entry in the team, as the calendar asks for it. */
  member: (teamId: string, userId: string) => Promise<number | null>
  /** The one calendar of the person's own that this Bot may write to; null for none, many or doubt. */
  calendar: (owner: Owner, botId: string) => Promise<Target | null>
  /** Marks the step as having set out to create its one event; false when it already had. */
  claim: (step: VoiceStep, waitId: string) => Promise<boolean>
  create: (owner: Owner, target: Target, event: SimpleEvent, botId: string) => Promise<unknown>
}

type Ctx = Pick<PreviewToolContext, 'sessionId' | 'userId'> & Partial<PreviewToolContext>

/** What it reads and writes for real; a test replaces the parts it has to. */
export const eventByVoiceDeps: EventDeps = {
  store: mongoBergaDriveStore(),
  waits: mongoDelegateStore(),
  now: () => new Date(),
  waitMs: CONFIRM_WAIT_MS,
  lookMs: CONFIRM_LOOK_MS,
  onlyReads: turnOnlyReads,
  step: async (userId, taskId) => {
    const doc = await bergaRequests().findOne({ 'steps.sessionId': taskId, voice: true, userId })
    const step = doc?.steps.find((one) => one.sessionId === taskId)

    if (!doc?.voiceCallId || doc.status !== 'running' || step?.status !== 'running') return null
    // Born held under the step's Bot: found only with that mark on it.
    const task = await agentConversations().findOne(
      { sessionId: taskId, userId, teamId: doc.teamId, voiceBorn: true } as never,
      { projection: { parentSessionId: 1, archivedAt: 1 } },
    )

    return task?.parentSessionId === step.botId && !task.archivedAt
      ? {
          requestId: doc._id,
          index: step.index,
          botId: step.botId,
          teamId: doc.teamId,
          callId: doc.voiceCallId,
          originSessionId: doc.originSessionId,
          used: step.voiceEvent !== undefined,
        }
      : null
  },
  member: currentEntry,
  calendar: (owner, botId) => ownCalendar(owner, botId),
  claim: async (step, waitId) =>
    (
      await bergaRequests().updateOne(
        {
          _id: step.requestId,
          status: 'running',
          steps: {
            $elemMatch: { index: step.index, status: 'running', voiceEvent: { $exists: false } },
          },
        },
        { $set: { 'steps.$.voiceEvent': waitId } },
      )
    ).modifiedCount === 1,
  create: (owner, target, event, botId) =>
    createEventFor(owner, target, event, { kind: 'bot', botId }),
}

type Account = {
  id: string
  calendars: () => Promise<Pick<CalendarView, 'id' | 'name' | 'accessRole' | 'hidden'>[]>
}

const accountsFor = async (owner: Owner, botId: string): Promise<Account[]> => {
  const out: Account[] = []

  for (const connection of await accountsOf(owner)) {
    const may = await allowBot(owner, { kind: 'bot', botId }, connection, ['create']).then(
      () => true,
      () => false,
    )

    if (may)
      out.push({
        id: connection._id.toHexString(),
        calendars: async () => (await calendarsOfAccount(connection, {})).calendars,
      })
  }

  return out
}

/**
 * The one calendar that is the person's own (its owner, not only someone who may write to it) on
 * an account this Bot may create events on, and not hidden from Bots. An account that cannot be
 * read now leaves a doubt, and its throw is a no for all of them.
 */
export async function ownCalendar(
  owner: Owner,
  botId: string,
  accounts: (owner: Owner, botId: string) => Promise<Account[]> = accountsFor,
): Promise<Target | null> {
  const own: Target[] = []

  for (const account of await accounts(owner, botId))
    for (const calendar of await account.calendars())
      if (calendar.accessRole === 'owner' && !calendar.hidden)
        own.push({ accountId: account.id, calendarId: calendar.id, name: calendar.name })

  return own.length === 1 ? (own[0] ?? null) : null
}

/** The permission of the call the request was confirmed in, for this Bot, with events allowed. */
async function allowed(deps: EventDeps, userId: string, step: VoiceStep) {
  if (!bergaActsFor({ userId, teamId: step.teamId })) return false
  const drive = bergaDriveLive(await deps.store.read(userId), deps.now())

  return (
    drive?.callId === step.callId &&
    drive.teamId === step.teamId &&
    drive.bots.includes(step.botId) &&
    drive.actions.includes('event')
  )
}

/** Everything that has to hold, read now: the step, the permission, the person and the calendar. */
async function standing(deps: EventDeps, ctx: Ctx) {
  if (agentCalendarEnabled() || !bergaActsByVoice() || (await deps.onlyReads(ctx))) return null
  const step = await deps.step(ctx.userId, ctx.sessionId)

  if (!step || step.used || !(await allowed(deps, ctx.userId, step))) return null
  const membership = await deps.member(step.teamId, ctx.userId)

  if (membership === null) return null
  const owner: Owner = { teamId: step.teamId, userId: ctx.userId, membership }
  const target = await deps.calendar(owner, step.botId)
  const name = target?.name.trim() ?? ''

  return target && name && name.length <= CALENDAR_NAME_MAX && !/[\p{Cc}\p{Cf}]/u.test(name)
    ? { step, owner, target: { ...target, name } }
    : null
}

const same = (a: Target, b: Target) => a.accountId === b.accountId && a.calendarId === b.calendarId

/**
 * `calendar_create_event` in a conversation held as started from a live call. Whatever the model
 * sent as account and calendar is ignored; what is created is what the person heard.
 */
export async function createEventByVoice(
  ctx: Ctx,
  args: unknown,
  deps: EventDeps = eventByVoiceDeps,
): Promise<ToolResult> {
  const event = simpleEvent(args, deps.now())
  const asked = event ? await standing(deps, ctx).catch(() => null) : null

  if (!event || !asked) return toolError(REFUSED)
  const { step, target } = asked
  const title = eventReading(event, target.name)

  // What cannot be read whole cannot be confirmed: it is not even asked.
  if (CARD_INTRO.length + title.length > REDACTED_MAX.card) return toolError(REFUSED)
  const waitId = `voice-event:${randomUUID()}`
  const result = await confirmByVoice(
    deps,
    ctx.userId,
    { id: step.callId, teamId: step.teamId },
    {
      waitId,
      sessionId: step.originSessionId,
      botId: step.botId,
      prompt: event.title,
      title,
      event: {
        requestId: step.requestId,
        step: step.index,
        accountId: target.accountId,
        calendarId: target.calendarId,
        read: {
          title: event.title,
          start: event.start,
          end: event.end,
          calendar: target.name,
          ...(event.timeZone ? { timeZone: event.timeZone } : {}),
        },
      },
    },
  ).catch(() => 'refused' as const)
  const log = (outcome: string) =>
    logEvent('info', 'mexerica.voice.relay.event_by_voice', {
      callId: step.callId,
      tool: EVENT_BY_VOICE,
      result: outcome,
    })

  if (result !== 'confirmed') {
    if (result !== 'unasked') log(result)

    return toolError(REFUSED)
  }
  // Read again after the yes: the step, the permission, the person, and the same one calendar.
  const still = await standing(deps, ctx).catch(() => null)

  if (
    !still ||
    !same(still.target, target) ||
    !(await deps.claim(step, waitId).catch(() => false))
  ) {
    log('lapsed')

    return toolError(REFUSED)
  }
  try {
    await deps.create(still.owner, target, event, step.botId)
  } catch {
    // Refused or failed, it may have reached the calendar: the step does not get another.
    log('unsure')

    return toolError(UNSURE)
  }
  log('created')

  return toolResult({
    created: true,
    note: 'Created as the owner heard it. Whether that time was free was not checked: say so, and do not say anything else about their calendar.',
  })
}
