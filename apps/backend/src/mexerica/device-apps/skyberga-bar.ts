// Device apps in Skyberga's own chat. That chat shows no card, so its computer asks on the bar: once
// for the access to an app, and each time something there is changed or deleted.
import { skybergaChatOf } from '../skyberga/chat-marker'
import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'
import { sameOwner } from '../skyberga/session-grant'
import { skybergaChatSession } from '../skyberga/session-permission'

import { shownTitle } from './cards'

import type { SkybergaChat } from '../skyberga/chat-marker'
import type { connect } from '../skyberga/wiring'
import type { DeviceAppCard } from './cards'
import type { DeviceAppGrantKey, DeviceAppGrantStore } from './grants'
import type { DeviceAppId } from './types'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** The apps the bar asks about. The others stay out of this chat. */
const BAR_APPS: ReadonlySet<DeviceAppId> = new Set(['reminders', 'calendar', 'notes'])
const KEPT_CHATS = 1000

export type BarQuestion =
  | { ask: 'access'; app: DeviceAppId }
  | { ask: 'change' | 'delete'; app: DeviceAppId; title: string }

/** `unavailable`: nobody saw the question, which is neither a yes nor a no. */
export type BarAnswer = 'yes' | 'no' | 'unavailable'

export type SkybergaBar = {
  chat: (sessionId: string) => Promise<SkybergaChat | null>
  ask: (ctx: PreviewToolContext, deviceId: string, question: BarQuestion) => Promise<BarAnswer>
  /** Whether Skyberga is open there and may act: not paused, closed or only showing. */
  acts: (sessionId: string) => Promise<boolean>
  /** Whether the person already said not now to this app in this request. */
  refused: (ctx: PreviewToolContext, app: DeviceAppId) => boolean
  refuse: (ctx: PreviewToolContext, app: DeviceAppId) => void
}

export const onBar = (app: DeviceAppId) => BAR_APPS.has(app)

/** The title of what a change or a removal is about, as the Agent read it. Null without one. */
export function changedTitle(args: Record<string, unknown>): string | null {
  const title = (args.expected as { title?: unknown } | null | undefined)?.title
  const shown = typeof title === 'string' ? shownTitle(title).trim() : ''

  return shown === '' ? null : shown
}

const connectLive: typeof connect = async (ctx, device) =>
  (await import('../skyberga/wiring')).connect(ctx, device)

export async function askOnBar(
  ctx: PreviewToolContext,
  deviceId: string,
  question: BarQuestion,
  open: typeof connect = connectLive,
): Promise<BarAnswer> {
  try {
    const link = await open(ctx, deviceId)
    const reply = (await link?.request('status')) as Record<string, unknown> | null | undefined
    const grant = reply?.grant

    if (!link || reply?.appQuestion !== true) return 'unavailable'
    if (!isSkybergaGrant(grant) || !sameOwner(link.owner, grant)) return 'unavailable'
    const answer = await link.request('app-question', { grant, ...question })

    return answer === 'yes' || answer === 'no' ? answer : 'unavailable'
  } catch {
    return 'unavailable'
  }
}

const BY_SCREEN =
  'Do it on the screen with skyberga_steps instead, and do not call device_app for this app again in this request.'

/** Asks for the access and keeps a yes. What to tell the Agent when there is none, or null. */
export async function barAccess(
  ctx: PreviewToolContext,
  bar: SkybergaBar,
  grants: Pick<DeviceAppGrantStore, 'set'>,
  key: DeviceAppGrantKey,
): Promise<string | null> {
  const answer = bar.refused(ctx, key.app)
    ? 'no'
    : await bar.ask(ctx, key.deviceId, { ask: 'access', app: key.app })

  if (answer === 'yes') {
    await grants.set(key, 'readWrite')

    return null
  }
  bar.refuse(ctx, key.app)

  return answer === 'no'
    ? `The person said not now to ${key.app}. Nothing was read or changed. ${BY_SCREEN}`
    : `This computer could not ask the person for access to ${key.app}. Nothing was read or changed. ${BY_SCREEN}`
}

/** The question before a change or a removal there. The title was checked by `changedTitle`. */
export const barApproves =
  (bar: SkybergaBar, app: DeviceAppId, title: string) =>
  async (ctx: PreviewToolContext, { deviceId }: { deviceId: string }, card: DeviceAppCard) =>
    (await bar.ask(ctx, deviceId, {
      ask: card.operation.startsWith('delete_') ? 'delete' : 'change',
      app,
      title,
    })) === 'yes'

export const NOT_IN_SKYBERGA = `Here device_app reaches only Reminders, Calendar and Notes of this computer. ${BY_SCREEN}`
export const NOT_ACTING =
  'Skyberga is paused, closed or only showing on this computer, so nothing was read or changed. Tell the person, in their language.'
export const NEEDS_TITLE =
  'To change or delete, pass expected.title as you read it, so the person sees what it is about. Nothing was changed.'

export function skybergaBar(): SkybergaBar {
  const refusals = new Map<string, { turn: string; apps: Set<DeviceAppId> }>()
  const of = ({ sessionId, turnKey }: PreviewToolContext) => {
    const kept = refusals.get(sessionId)

    return kept && kept.turn === turnKey ? kept.apps : undefined
  }

  return {
    chat: skybergaChatOf,
    acts: async (sessionId) => (await skybergaChatSession(sessionId)) === 'acts',
    ask: askOnBar,
    refused: (ctx, app) => of(ctx)?.has(app) === true,
    refuse(ctx, app) {
      const apps = of(ctx) ?? new Set()

      refusals.delete(ctx.sessionId)
      refusals.set(ctx.sessionId, { turn: ctx.turnKey ?? '', apps: apps.add(app) })
      const oldest = refusals.keys().next().value

      if (refusals.size > KEPT_CHATS && oldest !== undefined) refusals.delete(oldest)
    },
  }
}
