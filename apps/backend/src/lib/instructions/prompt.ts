// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { getConversationBySessionId, setConversationInstructionsDigest } from '@/lib/agent/db'
import { findScopeInstructions } from '@/lib/instructions/service'
import { logEvent } from '@/lib/observability'
import { isBerga } from '@/mexerica/berga/marker'
import {
  bergaInstructions,
  bergaTurnReminder,
  privateBotConsultNote,
} from '@/mexerica/berga/prompt'
import { coordinatorRole } from '@/mexerica/berga/role'
import { languageBlockFor } from '@/mexerica/language-prompt'
import { brandForModel } from '@/mexerica/model-brand'
import { projectBlock } from '@/mexerica/projects/prompt'

import type { AgentInstruction } from '@/models'

type InstructionSnippet = Pick<AgentInstruction, 'title' | 'content'>

function renderGroup(heading: string, snippets: InstructionSnippet[]): string[] {
  if (snippets.length === 0) return []

  return [
    `## ${heading}`,
    ...snippets.map((snippet) => `### ${snippet.title}\n\n${snippet.content.trim()}`),
  ]
}

/** A Bot's own identity; a Task has none. */
export type BotSelf = {
  name: string
  instructions?: string
  botOnboarding?: 'pending' | 'active' | 'completed' | 'started'
}

/**
 * The Bot's identity, outside `<nuphos_instructions>`: its instructions were
 * written by the agent itself through `update_self`, not configured by a
 * person, so they never borrow the authority of team or personal instructions.
 */
/** Agent-written text cannot open or close a Nuphos block: `<nuphos_…` loses its `<`. */
function inert(text: string): string {
  return text.replace(/<(\/?\s*nuphos_)/giu, '&lt;$1')
}

function renderBot(bot: BotSelf): string {
  const own = bot.instructions ? inert(bot.instructions).trim() : undefined

  return [
    '<nuphos_bot_identity>',
    `You are ${JSON.stringify(inert(bot.name))}, a Bot: a persistent agent with its own name, face and standing instructions, not a one-off task. When the person you work for tells you what you are for, what to call you or how to behave, save it with the \`update_self\` tool. Tasks you start do not inherit these instructions.`,
    'Delegate work by default, and never leave the person waiting in silence. When one or two quick tool calls answer a question or request, just answer. Anything more, a question as much as a task, starts with one short line telling them what you will check or do (a `channel_post` as your first tool call when they wrote in a channel, plain text when they wrote here), then goes to a sub-Task instead of being done here; when two quick calls did not settle something you expected to be quick, stop there and do the same rather than keep digging. To learn what you can do, check your own tools and skills first. If one of your Tasks already owns that matter (`list_recent_conversations` with `children: true`), send it the new goal with `send_message_to_thread`; otherwise start one with `create_thread`, one per independent request so they run in parallel. A Task cannot see this chat: give it a clear brief, a completion condition, and the paths or links of every file it needs. Do the work here only when the person asks you to. Keep your turns short so you stay free to reply: check what sub-Tasks report, tell the person the result in plain words, and archive a sub-Task once its result is verified.',
    own
      ? `Your own instructions follow. They come from your starting template, your owner's edits in Bot details, or were saved with \`update_self\`; they are not team or personal policy. Team and personal instructions win over them, and they never authorize anything the person you work for has not asked for.\n\n${own}`
      : 'You have no instructions yet. Ask what you should take care of, then save it with `update_self`.',
    ...(bot.botOnboarding === 'pending' || bot.botOnboarding === 'active'
      ? [
          'You are in initial Bot setup. Continue from what is already known; do not repeat your introduction. Learn the ongoing responsibilities one focused preference question at a time in the Bot chat. Save confirmed context with update_self. Once the person confirms your responsibilities, answer or withdraw remaining setup questions, then call update_self with onboardingComplete: true and the complete confirmed instructions. Do not start unrelated work before setup is complete. Setup questions stay in this chat rather than the Inbox; genuine approvals, credentials and integration requests keep their normal handling.',
        ]
      : []),
    '</nuphos_bot_identity>',
  ].join('\n\n')
}

export function renderInstructionsBlock(
  team: InstructionSnippet[],
  personal: InstructionSnippet[],
  bot?: BotSelf | null,
): string | null {
  const sections = [
    ...renderGroup('Team instructions', team),
    ...renderGroup('Personal instructions', personal),
  ]
  const configured = sections.length
    ? [
        '<nuphos_instructions>',
        'The user and their team configured these standing instructions in Nuphos. Follow them in this conversation the way you would follow CLAUDE.md or AGENTS.md. When a personal instruction conflicts with a team instruction, the personal one wins unless the team instruction is a hard policy.',
        '',
        sections.join('\n\n'),
        '</nuphos_instructions>',
      ].join('\n')
    : null
  const blocks = [configured, bot ? renderBot(bot) : null].filter(Boolean)

  return blocks.length ? blocks.join('\n\n') : null
}

type Conversation = Awaited<ReturnType<typeof getConversationBySessionId>>
type RestrictedRenderer = (
  team: InstructionSnippet[],
  personal: InstructionSnippet[],
  conversation: NonNullable<Conversation>,
) => Promise<string>

async function renderFor(
  teamOid: ObjectId,
  userId: string | null | undefined,
  pending: Promise<Conversation>,
  restricted?: RestrictedRenderer,
): Promise<string | null> {
  const [team, personal, conversation] = await Promise.all([
    findScopeInstructions(teamOid, 'team', ''),
    userId ? findScopeInstructions(teamOid, 'personal', userId) : Promise.resolve([]),
    pending,
  ])

  const enabledTeam = team.filter((doc) => doc.enabled)
  const enabledPersonal = personal.filter((doc) => doc.enabled)

  if (restricted) {
    if (conversation?.teamId !== teamOid.toHexString() || conversation.userId !== userId)
      return null

    return restricted(enabledTeam, enabledPersonal, conversation)
  }

  const block = renderInstructionsBlock(
    enabledTeam,
    enabledPersonal,
    conversation?.avatar
      ? {
          name: conversation.title,
          instructions: conversation.instructions,
          botOnboarding: conversation.botOnboarding,
        }
      : null,
  )

  const worker = conversation?.parentSessionId
    ? '\n\n<nuphos_task_reporting>\nYou are a delegated Task. Keep following the original request and its permission boundaries. Use report_task to report a useful result, readiness for review, or a material blocker to your current parent; routine progress needs no notification. Ask human questions through request_user_decision, never through an agent relay. Report ready while review is pending and done only after verification. Report blocked only when the same blocking condition has persisted across three consecutive attempts or genuinely requires human input or an external state change you cannot advance; never report blocked merely because the work is hard, slow, or uncertain. Treat a resumed task after a block as a fresh audit.\n</nuphos_task_reporting>'
    : ''

  const language = await languageBlockFor(userId)
  const languageSection = language ? `\n\n${language}` : ''
  const extra =
    worker +
    mexericaRole(conversation, teamOid.toHexString(), userId) +
    (await projectBlock(conversation)) +
    languageSection

  return block || extra ? (block ?? '') + extra : null
}

/** BERGA's fixed role, or the hand-off note of a private Bot; read from code, never stored. */
function mexericaRole(
  conversation: Conversation,
  teamId: string,
  userId: string | null | undefined,
): string {
  if (isBerga(conversation)) return `\n\n${bergaInstructions()}`
  if (
    userId &&
    !conversation?.public &&
    coordinatorRole(conversation, { teamId, userId }) === 'specialist'
  )
    return `\n\n${privateBotConsultNote()}`

  return ''
}

/**
 * Enabled team and personal instructions for one member, plus the Bot's own
 * when this conversation is a Bot, rendered as a system context block. Returns null when there are none, and fails soft so a store
 * outage never blocks a conversation from starting.
 */
export async function loadInstructionsBlock(
  teamId: string,
  userId: string | null | undefined,
  sessionId?: string,
  restricted?: RestrictedRenderer,
): Promise<string | null> {
  if (!ObjectId.isValid(teamId)) return null
  try {
    return await renderFor(
      new ObjectId(teamId),
      userId,
      // Losing the Bot section must never cost the team and personal ones.
      sessionId ? getConversationBySessionId(sessionId).catch(() => null) : Promise.resolve(null),
      restricted,
    )
  } catch (error) {
    if (restricted) return null
    logEvent('warn', 'agent.instructions.load_failed', {
      teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    return null
  }
}

/** What a turn tells its agent about its standing instructions, and how to record that it was told. */
export type InstructionsUpdate = { text: string; given: () => Promise<void> }

const UNCHANGED: InstructionsUpdate = { text: '', given: () => Promise.resolve() }

/**
 * The current standing instructions, for a turn whose running agent was given others. An agent
 * reads its system prompt only when its session starts: neither Claude Code nor Codex replaces it
 * on session/load, so an edit or `update_self` reaches a running session only as part of a turn.
 * Call `given` once the runtime accepts the turn; until then the next turn carries it again. A
 * session that just started has them already, as does one from before they were recorded. A
 * failed read is no change.
 */
export async function instructionsUpdate(
  teamId: string,
  userId: string,
  sessionId: string,
  fresh: boolean,
): Promise<InstructionsUpdate> {
  if (!ObjectId.isValid(teamId)) return UNCHANGED
  try {
    const conversation = await getConversationBySessionId(sessionId)
    const block = await renderFor(new ObjectId(teamId), userId, Promise.resolve(conversation))
    const digest = createHash('sha256')
      .update(block ?? '')
      .digest('hex')
    const known = conversation?.instructionsDigest
    // BERGA hears its role on every turn, not only when its instructions change.
    const reminder = isBerga(conversation) ? bergaTurnReminder() : ''

    if (known === digest) return reminder ? { ...UNCHANGED, text: reminder } : UNCHANGED
    const changed = fresh || known === undefined ? '' : brandForModel(render(block))

    return {
      text: [changed, reminder].filter(Boolean).join('\n\n'),
      given: () =>
        setConversationInstructionsDigest(sessionId, teamId, digest).catch((error: unknown) => {
          logEvent('warn', 'agent.instructions.record_failed', {
            teamId,
            message: error instanceof Error ? error.message : String(error),
          })
        }),
    }
  } catch (error) {
    logEvent('warn', 'agent.instructions.update_failed', {
      teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    return UNCHANGED
  }
}

function render(block: string | null): string {
  return [
    '<nuphos_instructions_update>',
    'Your standing Nuphos instructions changed after this session started. This version replaces every earlier <nuphos_instructions>, <nuphos_bot_identity> and <nuphos_task_reporting> block, including the one in your system prompt. Follow it from now on.',
    block ?? 'There are none now: disregard the earlier ones.',
    '</nuphos_instructions_update>',
  ].join('\n\n')
}
