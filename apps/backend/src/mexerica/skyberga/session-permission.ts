// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Opening Skyberga in Act or in the background is the person's yes for apps and Chrome in that
// conversation, for as long as the session is open. Skyberga's own tools then run without a card:
// the desktop still asks at its fixed lock (password, Vault and payment). A second way to the same
// screen has no such lock, so it is turned down without a card and sent to Skyberga's tool.
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

import { isSkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'

import { skybergaEnabled } from './legacy'
import { sameOwner } from './session-grant'

const COVERED = new Set([
  'skyberga_steps',
  'skyberga_act',
  'skyberga_show',
  'skyberga_ink',
  'chrome_extension',
])
const SECOND_WAY = new Set(['local_cua', 'local_browser'])
/** The OpenAI app's own computer use, which Codex exposes by itself. */
const OPENAI_CUA = /^(?:mcp__cua_repl__|mcp\.cua_repl\.)/u
const OPENS_APP = /^\s*open\s+(?:-[ab]\s|["']?https?:)/u

export const USE_SKYBERGA =
  'Not run: Skyberga is open on this computer and the person already allowed apps and Chrome ' +
  'through it. Do it now with the skyberga_steps tool, without asking for access.'

const SKYBERGA_OPEN =
  'Skyberga is open on the person’s computer and they already allowed apps and Chrome through it. ' +
  'For anything on that screen use skyberga_steps right away. Do not ask for access to an app, and ' +
  'do not use another computer or browser control tool.'

const acts = (mode: unknown) => mode === 'act' || mode === 'background'

export type AskedCall = { name: string | null; id?: string; server?: string; input?: unknown }
export type SkybergaAnswer = 'allow' | 'use_skyberga'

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

/** The mode of the session this conversation has open on its owner's computer. */
async function openMode(turn: Turn) {
  const { connect } = await import('./wiring')
  const link = await connect({ ...turn, locale: 'en' }, undefined)
  const reply = (await link?.request('status')) as { grant?: unknown } | null | undefined
  const grant = reply?.grant

  return link && isSkybergaGrant(grant) && sameOwner(link.owner, grant) ? grant.mode : null
}

const defaults: Deps = { enabled: skybergaEnabled, mode: openMode }

/** Tells the agent that Skyberga is open, so it starts with its tool and asks for no access. */
export async function skybergaTurnLine(
  turn: { userId?: string; actorUserId?: string; teamId?: string | null } & {
    sessionId?: string
    humanTurn?: boolean
  },
  deps: Deps = defaults,
  waitMs = 1500,
): Promise<string | null> {
  const { userId, teamId, sessionId, humanTurn } = turn

  if (!deps.enabled() || !humanTurn || !userId || !teamId || !sessionId) return null
  if ((turn.actorUserId ?? userId) !== userId) return null
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs)
  })
  const mode = await Promise.race([deps.mode({ userId, teamId, sessionId }), late])
    .catch(() => null)
    .finally(() => clearTimeout(timer))

  return acts(mode) ? SKYBERGA_OPEN : null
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

  return acts(mode) ? answer : null
}
