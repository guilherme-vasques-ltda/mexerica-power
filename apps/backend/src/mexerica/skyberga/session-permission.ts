// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Opening Skyberga in Act or in the background is the person's yes for apps and Chrome in that
// conversation, for as long as the session is open. Skyberga's own tools then run without a card:
// the desktop still asks at its fixed lock (password, Vault and payment). A second way to the same
// screen has no such lock, so it is turned down without a card and sent to Skyberga's tool.
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { Closed } from './session-status'

import { skybergaChatOf } from './chat-marker'
import { skybergaEnabled } from './legacy'
import { pausedByPerson } from './session-status'
import { onlyAsksForWork } from './steps-request'
import { stepActions } from './steps-tool'
import { screenForTurn } from './turn-screen'
import type { ComputerRequest } from './turn-screen'

const COVERED = new Set([
  'skyberga_steps',
  'skyberga_act',
  'skyberga_show',
  'skyberga_ink',
  'chrome_extension',
])
const SECOND_WAY = new Set(['local_cua', 'local_browser'])
/** The OpenAI app's own computer use, which Codex exposes by itself. */
const OPENAI_CUA = /^mcp(?:__|\.).*cua_repl(?:__|\.)/u
const OPENS_APP = /^\s*open\s+(?:-[ab]\s|["']?https?:)/u

export const USE_SKYBERGA =
  'Not run: Skyberga is open on this computer and the person already allowed apps and Chrome ' +
  'through it. Do it now with the skyberga_steps tool, without asking for access.'

const acts = (mode: unknown) => mode === 'act' || mode === 'background'

export type AskedCall = { name: string | null; id?: string; server?: string; input?: unknown }
export type SkybergaAnswer = 'allow' | 'use_skyberga' | 'paused'

function kindOf({ name, id, server, input }: AskedCall): SkybergaAnswer | null {
  if (name && name !== 'local_exec')
    return COVERED.has(name) ? 'allow' : SECOND_WAY.has(name) ? 'use_skyberga' : null
  if (server === 'cua_repl' || (id && OPENAI_CUA.test(id))) return 'use_skyberga'
  if (!name && id?.startsWith('mcp')) return null
  const command = (input as { command?: unknown } | null | undefined)?.command

  return typeof command === 'string' && OPENS_APP.test(command) ? 'use_skyberga' : null
}

type Turn = Pick<
  PreviewToolContext,
  'userId' | 'conversationOwnerUserId' | 'teamId' | 'sessionId' | 'turnOrigin' | 'turnHuman'
>
type Deps = { enabled: () => boolean; mode: (turn: Turn) => Promise<unknown> }

async function openSession(turn: Turn, device?: string, closed?: Closed) {
  const { connect } = await import('./wiring')
  const { status } = await import('./session-status')
  const link = await connect({ ...turn, locale: 'en' }, device)
  const live = link && (await status(link, undefined, closed))

  return live && { ...live, request: link.request, deviceId: link.owner.deviceId }
}

/** No session shows while the person holds a pause: the mode it was put on. */
type Held = { paused: unknown }
const isHeld = (mode: unknown): mode is Held =>
  typeof mode === 'object' && mode !== null && 'paused' in mode

/** The mode of the open session, or what a pause the person holds was put on. */
async function openMode(turn: Turn, device?: string) {
  let held: Held | null = null
  const session = await openSession(turn, device, (reply) => {
    if (pausedByPerson(reply)) held = { paused: (reply as { mode?: unknown }).mode }
  })

  return session?.grant.mode ?? held
}

const defaults: Deps = { enabled: skybergaEnabled, mode: openMode }

type StepSession = {
  grant: { mode: string }
  request?: ComputerRequest
  deviceId?: string
  steps: boolean
  pointer: boolean
  files?: boolean
  settings?: boolean
  windows?: boolean
  replaceText?: boolean
}

/** Nothing was called yet, and the request may have nothing to do with the screen. */
const PAUSED_TURN =
  'The person paused Skyberga. If this request needs the screen, do not call skyberga_steps or ' +
  'another screen or browser control tool: tell them, in their language, to press Continue in ' +
  'the Skyberga bar and then ask you again. If it does not, such as a question about an attached ' +
  'crop or file, answer it as usual.'

/** Tells the agent that Skyberga is open, so it starts with its tool and asks for no access. */
export async function skybergaTurnLine(
  turn: { userId?: string; actorUserId?: string; teamId?: string | null } & {
    sessionId?: string
    humanTurn?: boolean
    /** The turn the request opened: with it, the window in front is read for Skyberga's own chat. */
    turnKey?: string
    origin?: string
  },
  deps: {
    enabled: () => boolean
    status: (turn: Turn, device?: string, closed?: Closed) => Promise<StepSession | null>
    screen?: typeof screenForTurn
  } = { enabled: skybergaEnabled, status: openSession, screen: screenForTurn },
  waitMs = 1500,
): Promise<string | null> {
  const { userId, teamId, sessionId, humanTurn } = turn

  if (!deps.enabled() || !humanTurn || !userId || !teamId || !sessionId) return null
  if ((turn.actorUserId ?? userId) !== userId) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs)
  })
  let paused = false
  const asked = deps.status({ userId, teamId, sessionId }, undefined, (reply) => {
    paused = pausedByPerson(reply)
  })
  const live = await Promise.race([asked, late])
    .catch(() => null)
    .finally(() => clearTimeout(timer))

  if (paused) return PAUSED_TURN

  if (!live || !acts(live.grant.mode)) return null
  if (!live.steps)
    return 'Skyberga is open but cannot run step lists here. Do not switch to another computer or browser control tool.'

  const owner = { userId, teamId, sessionId, turnKey: turn.turnKey }
  // Only a turn in which skyberga_steps itself would read.
  const read =
    turn.origin === 'user' ? ((await deps.screen?.(owner, live).catch(() => null)) ?? null) : null

  return (
    'Skyberga is open. For this screen use skyberga_steps now. Start with the requested target: ' +
    '{"steps":[{"action":"open_app","app":"…"}]} or {"steps":[{"action":"open_url","url":"…"}]}. ' +
    (read
      ? 'What is open is in screen_now below: when the request depends on it, work from it in your first call. '
      : 'If the request depends on what is open, read it with {"steps":[]} instead. ') +
    'Do not assume which browser is open. ' +
    'Do not ask again or use another computer or browser control tool. ' +
    `Only these actions: ${stepActions(live.pointer, live.files, live.settings, live.windows).join(', ')}.` +
    (live.replaceText
      ? ' Use type with replace:true only to replace the whole value as requested, not to add text. ' +
        'In a Windows file dialog, fill File name before clicking Open or Save. ' +
        'A done result from replacing File name confirms the exact field value even if the screen hides it. ' +
        'Use that proof only in the same unchanged dialog; it does not confirm the file was saved. ' +
        'If the filename is not confirmed, do not click Open or Save. ' +
        'The to value on a save identifies the file to check; it does not fill File name. ' +
        'Do not send a selection shortcut first.'
      : '') +
    (read ? `\n${read}` : '')
  )
}

/** What the open session answers for this call; null leaves it to the usual rules. */
export async function skybergaAnswer(
  turn: Turn,
  call: AskedCall,
  deps: Deps = defaults,
): Promise<SkybergaAnswer | null> {
  const answer = kindOf(call)

  if (!answer || !deps.enabled() || turn.turnHuman !== true || turn.turnOrigin === 'trigger')
    return null
  if ((turn.conversationOwnerUserId ?? turn.userId) !== turn.userId) return null
  const mode = await deps.mode(turn).catch(() => null)

  if (!isHeld(mode)) return acts(mode) ? answer : null
  if (call.name !== 'skyberga_steps') return null
  // A list is turned down at once: it must not run on an approval given while it was paused.
  if (!onlyAsksForWork(call.input)) return 'paused'

  // Asking for work already started runs nothing: it is answered as with the session open.
  return acts(mode.paused) ? answer : null
}

/** In Skyberga's own chat, what its session on that computer lets run: null in any other chat. */
export type ChatSession = 'acts' | 'shows' | 'closed' | 'paused' | 'paused_idle' | null
type ChatDeps = {
  chat: typeof skybergaChatOf
  mode: (turn: Turn, device?: string) => Promise<unknown>
}

export const NOT_IN_SKYBERGA =
  'Not run: nobody can answer an approval or a question card in the Skyberga panel. Do it another ' +
  'way with skyberga_steps, or say in your reply what is left for the person.'

export async function skybergaChatSession(
  sessionId: string,
  deps: ChatDeps = { chat: skybergaChatOf, mode: openMode },
): Promise<ChatSession> {
  const chat = await deps.chat(sessionId)

  if (!chat) return null
  const { userId, teamId, deviceId } = chat
  const mode = await deps.mode({ userId, teamId, sessionId }, deviceId).catch(() => null)

  if (isHeld(mode)) return acts(mode.paused) ? 'paused' : 'paused_idle'

  return acts(mode) ? 'acts' : mode === 'show' ? 'shows' : 'closed'
}

/** Whether a call the person's own message led to runs there. The Vault stays with the person. */
export function runsInSkybergaChat(session: ChatSession, call: AskedCall): boolean {
  const { name, id } = call

  if (session === 'shows') return name === 'skyberga_show' || name === 'skyberga_ink'
  // On pause only asking for work already started runs there.
  if (session === 'paused') return name === 'skyberga_steps' && onlyAsksForWork(call.input)

  return session === 'acts' && !/vault/iu.test(name ?? id ?? '')
}

/** Whether a tool goes on after a reading of the screen: the ones that work on it, there alone. */
export const screenAfterRead = async (name: string, sessionId: string, deps?: ChatDeps) =>
  COVERED.has(name) && runsInSkybergaChat(await skybergaChatSession(sessionId, deps), { name })

/** For a command a runtime does not ask about: null runs it, else what the agent is told. */
export const commandInSkybergaChat = (session: ChatSession, mayRun: boolean) =>
  session === 'acts' && mayRun ? null : NOT_IN_SKYBERGA
