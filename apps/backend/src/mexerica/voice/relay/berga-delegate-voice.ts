import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { isBot } from '@/lib/agent/db/access'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logEvent } from '@/lib/observability'

import { mongoDelegateStore } from './berga-delegate-store'
import { bergaDriveLive, mongoBergaDriveStore } from './berga-drive'
import { REDACTED_MAX } from './redact'

import type { DelegateStore, DelegateWait } from './berga-delegate-store'
import type { BergaDriveStore } from './berga-drive'
import type { ChatBridge } from './chat'
import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'

/**
 * The one thing the Berga may do in a live call besides telling how the work is going: hand one
 * request to one of the person's own Bots, after the person says a plain yes to it.
 *
 * A voice in a call proves nobody, so the yes gives no permission by itself. It only confirms one
 * request inside what the person allowed before the drive, in the app, for this one call
 * (berga-drive.ts): the call that took that permission, still in force, in this team, for a Bot
 * named in it. Without that, nothing is asked and the request is refused.
 *
 * What is confirmed is made here, never by the model: the Bot's own name and the whole request,
 * short enough to be said in one sentence. The call reads it as it reads a card, and the same rules
 * decide the answer (operator.ts): the person's own words, begun after the sentence was played and
 * past the echo margin, placed in time, and exactly a yes. Anything else, silence, or the call
 * ending, refuses it. One request waits at a time, each is confirmed once, and a call confirms a
 * few at most. What waits is kept with the permission itself (berga-delegate-store.ts), so the
 * call sees it and answers it whichever server it is on, and it is refused when its time is up.
 *
 * A yes forwards the request; it does not run anything. The Bot that takes it runs held, as every
 * step of a request made on a voice turn does (origin.ts).
 */

export const BERGA_DELEGATE = 'berga_delegate'
/** The request has to be said whole, in one sentence with the Bot's name. */
export const DELEGATE_PROMPT_MAX = 100
export const DELEGATE_BOT_NAME_MAX = 30
/** Requests one call may confirm. */
export const DELEGATES_PER_CALL = 3
/** How long a request waits for its answer. */
export const DELEGATE_WAIT_MS = 45_000

const REFUSED =
  'Not forwarded. By voice only one short request to one of the Bots the owner allowed for this call can be forwarded, after the owner says yes. Tell the owner, in their language, to send this from the app.'

/** How often the Berga's turn looks for the call's answer. */
const LOOK_MS = 250

/**
 * A request the person confirmed aloud is being forwarded now, and the call that heard the yes:
 * read by the Berga's own tool, and kept with the request as the one call that may start it.
 */
const confirming = new AsyncLocalStorage<string>()

export const voiceConfirmed = (tool: string) =>
  tool === BERGA_DELEGATE && confirming.getStore() !== undefined
/** The call that heard the yes for the request being forwarded now, and no other call. */
export const confirmedCall = () => confirming.getStore()
export const forwardingFor = <T>(callId: string, run: () => T) => confirming.run(callId, run)

export const bergaActsByVoice = () =>
  config.mexericaVoice.berga === true && config.mexericaVoice.bergaActs === true

type Step = { botId: string; prompt: string }

/** One step, to one Bot, with nothing after it and a request short enough to be said whole. */
export function oneShortStep(args: unknown): Step | null {
  const steps = (args as { steps?: unknown } | null)?.steps

  if (!Array.isArray(steps) || steps.length !== 1) return null
  const step = steps[0] as Record<string, unknown> | null

  if (!step || typeof step !== 'object') return null
  const { botId, prompt, dependsOn } = step

  if (dependsOn !== undefined && !(Array.isArray(dependsOn) && dependsOn.length === 0)) return null
  if (typeof botId !== 'string' || !botId || typeof prompt !== 'string') return null
  const text = prompt.replace(/\s+/gu, ' ').trim()

  return text && text.length <= DELEGATE_PROMPT_MAX && !/[\r\n]/u.test(prompt)
    ? { botId, prompt: text }
    : null
}

export type DelegateDeps = {
  store: BergaDriveStore
  now: () => Date
  /** The Bot's own name, when it is the person's own Bot in this team. */
  botName: (bot: { userId: string; teamId: string; botId: string }) => Promise<string | null>
  teamOf: (sessionId: string) => Promise<string | undefined>
  /** What waits for a call's yes, wherever that call runs. */
  waits: DelegateStore
  waitMs: number
  lookMs: number
}

const real: DelegateDeps = {
  store: mongoBergaDriveStore(),
  now: () => new Date(),
  botName: async ({ userId, teamId, botId }) => {
    const bot = await agentConversations().findOne({ sessionId: botId, userId, teamId })

    return bot && isBot(bot) && !bot.archivedAt && !bot.external ? (bot.title ?? null) : null
  },
  teamOf: async (sessionId) =>
    (await agentConversations().findOne({ sessionId }, { projection: { teamId: 1 } }))?.teamId ??
    undefined,
  waits: mongoDelegateStore(),
  waitMs: DELEGATE_WAIT_MS,
  lookMs: LOOK_MS,
}

/** The permission this request may use now: of a call, in force, in this team, naming this Bot. */
async function allowedCall(
  deps: DelegateDeps,
  who: { userId: string; teamId: string },
  botId: string,
  callId?: string,
) {
  const drive = bergaDriveLive(await deps.store.read(who.userId), deps.now())

  return drive?.callId &&
    drive.teamId === who.teamId &&
    drive.bots.includes(botId) &&
    (callId === undefined || drive.callId === callId)
    ? drive.callId
    : undefined
}

/** Whether a request made on a call may still start a step: only while that call's permission holds. */
export async function voiceRequestLive(
  request: { userId: string; teamId: string; voiceCallId?: string },
  botId: string,
  deps: Pick<DelegateDeps, 'store' | 'now'> = real,
) {
  return (
    request.voiceCallId !== undefined &&
    (await allowedCall(deps as DelegateDeps, request, botId, request.voiceCallId)) !== undefined
  )
}

/**
 * Asks the person, through their call, and answers the step to forward when they said yes and the
 * permission still holds right after. Null is a refusal, whatever the reason.
 */
export async function askDelegateByVoice(
  ctx: { userId: string; sessionId: string },
  args: unknown,
  deps: DelegateDeps = real,
): Promise<(Step & { callId: string }) | null> {
  const step = bergaActsByVoice() ? oneShortStep(args) : null
  const teamId = step ? await deps.teamOf(ctx.sessionId) : undefined

  if (!step || !teamId) return null
  const who = { userId: ctx.userId, teamId }
  const callId = await allowedCall(deps, who, step.botId)
  const name = callId ? await deps.botName({ ...who, botId: step.botId }) : null

  if (!callId || !name?.trim() || name.trim().length > DELEGATE_BOT_NAME_MAX) return null
  const title = `ask ${name.trim()}: ${step.prompt}`

  if (title.length > REDACTED_MAX.card) return null
  const call = { id: callId, teamId }
  const wait: DelegateWait = {
    waitId: `voice-delegate:${randomUUID()}`,
    sessionId: ctx.sessionId,
    ...step,
    title,
    until: new Date(deps.now().getTime() + deps.waitMs),
  }

  // Kept only when nothing else waits and this call has not confirmed its few yet.
  if (!(await deps.waits.ask(ctx.userId, call, wait, DELEGATES_PER_CALL, deps.now()))) return null
  let answer: boolean | undefined

  while (answer === undefined) {
    await Bun.sleep(deps.lookMs)
    const seen = await deps.waits.read(ctx.userId, callId, deps.now()).catch(() => null)

    // Gone, replaced or out of time is a no: the call ended, or the permission did.
    answer = seen?.waitId === wait.waitId ? seen.answer : false
  }
  // Used once, in one write that holds only while the permission is still this call's, for this
  // Bot: taken back, lapsed or another call's by now is a no, on whichever server this runs.
  const used =
    answer && (await deps.waits.use(ctx.userId, call, wait, DELEGATES_PER_CALL, deps.now()))

  if (!used) await deps.waits.drop(ctx.userId, wait.waitId).catch(() => undefined)
  logEvent('info', 'mexerica.voice.relay.berga_delegate', {
    callId,
    tool: BERGA_DELEGATE,
    result: used ? 'confirmed' : answer ? 'lapsed' : 'refused',
  })

  return used ? { ...step, callId } : null
}

/**
 * The Berga's forwarding tool in a conversation held by a live call: asked as above, then run once
 * with what was confirmed and nothing else of what the model sent. The model is told only whether
 * it was forwarded, never that anything was done.
 */
export async function delegateByVoice(
  ctx: { userId: string; sessionId: string },
  args: unknown,
  handler: ToolHandler,
  deps: DelegateDeps = real,
): Promise<ToolResult> {
  const step = await askDelegateByVoice(ctx, args, deps).catch(() => null)

  if (!step) return toolError(REFUSED)
  const steps = [{ botId: step.botId, title: step.prompt, prompt: step.prompt }]
  const result = await forwardingFor(step.callId, () => handler({ steps }))

  return result.isError
    ? toolError('Not forwarded. Tell the owner to send this from the app.')
    : toolResult({
        forwarded: true,
        note: 'Forwarded to the Bot; nothing is done yet. Say it was forwarded, and read berga_overview before saying anything more about it.',
      })
}

/**
 * The call's view of its conversation, with the request that waits for this call's yes shown as
 * its one card. Only the call that took the permission sees it; any other card waiting with it
 * leaves both to the app, as two cards always do.
 */
export function withDelegateCard(
  bridge: ChatBridge,
  call: { id: string; userId: string; sessionId: string },
  deps: Pick<DelegateDeps, 'waits' | 'now'> = real,
): ChatBridge {
  const mine = async () => {
    const wait = bergaActsByVoice()
      ? await deps.waits.read(call.userId, call.id, deps.now()).catch(() => null)
      : null

    return wait?.sessionId === call.sessionId && wait.answer === undefined ? wait : undefined
  }
  const card = (wait: DelegateWait) => ({
    waitId: wait.waitId,
    toolCallId: wait.waitId,
    approvalId: `voice:${wait.waitId}`,
    tool: BERGA_DELEGATE,
    title: wait.title,
    input: { botId: wait.botId, prompt: wait.prompt },
    server: true as const,
  })
  const answer = async (waitId: string, yes: boolean) =>
    (await mine())?.waitId === waitId
      ? deps.waits.answer(call.userId, call.id, waitId, yes, deps.now())
      : yes
        ? bridge.allowOnce(waitId)
        : bridge.denyOnce(waitId)

  return {
    ...bridge,
    waiting: async () => {
      const [base, wait] = await Promise.all([bridge.waiting(), mine()])

      if (!wait) return base
      const ids = [...base.ids, wait.waitId]

      return { count: ids.length, ids, card: ids.length === 1 ? card(wait) : null }
    },
    find: async (toolCallId) => {
      const wait = await mine()

      return wait?.waitId === toolCallId
        ? { waitId: wait.waitId, userId: call.userId, sessionId: wait.sessionId }
        : bridge.find(toolCallId)
    },
    allowOnce: (waitId) => answer(waitId, true),
    denyOnce: (waitId) => answer(waitId, false),
  }
}
