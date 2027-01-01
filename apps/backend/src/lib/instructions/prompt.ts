// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { getConversationBySessionId, setConversationInstructionsDigest } from '@/lib/agent/db'
import { findScopeInstructions } from '@/lib/instructions/service'
import { logEvent } from '@/lib/observability'
import { contextPolicy, pausedInstructions } from '@/mexerica/context-policy'
import { contentRule } from '@/mexerica/agent-prompt/content-rule'
import { renderBot } from '@/mexerica/agent-prompt/identity'
import type { BotSelf } from '@/mexerica/agent-prompt/identity'
import { isDelegatedTask } from '@/mexerica/agent-prompt/roles'
import { mexericaRole } from '@/mexerica/agent-prompt/mexerica-role'
import { isBerga } from '@/mexerica/berga/marker'
import { bergaTurnReminder } from '@/mexerica/berga/prompt'
import { resolveBotTopicRoot } from '@/mexerica/bot-topics/store'
import { movedFilesBlock } from '@/mexerica/conversation-move/prompt'
import { languageBlockFor } from '@/mexerica/language-prompt'
import { brandForModel } from '@/mexerica/model-brand'
import { projectPrompt } from '@/mexerica/projects/prompt'
import { lostProjectBlock } from '@/mexerica/projects/reach'
import { openingRulesGiven } from '@/mexerica/projects/rule-receipt'
import { demoteEmbeddedH1 } from '@/mexerica/prompt-hygiene'
import { renderResponseStyle } from '@/mexerica/response-style/prompt'
import { readResponseStyle } from '@/mexerica/response-style/store'

import type { AgentInstruction } from '@/models'

type InstructionSnippet = Pick<AgentInstruction, 'title' | 'content'>

function renderGroup(heading: string, snippets: InstructionSnippet[]): string[] {
  if (snippets.length === 0) return []

  return [
    `## ${heading}`,
    ...snippets.map(
      (snippet) => `### ${snippet.title}\n\n${demoteEmbeddedH1(snippet.content.trim(), 4)}`,
    ),
  ]
}

export type { BotSelf } from '@/mexerica/agent-prompt/identity'

export function renderInstructionsBlock(
  team: InstructionSnippet[],
  personal: InstructionSnippet[],
  bot?: BotSelf | null,
  responseStyle?: string | null,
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
  const blocks = [
    configured,
    bot ? renderBot(bot) : null,
    renderResponseStyle(responseStyle),
  ].filter(Boolean)

  return blocks.length ? blocks.join('\n\n') : null
}

type Conversation = Awaited<ReturnType<typeof getConversationBySessionId>>

export class BotTopicPromptUnavailable extends Error {
  constructor() {
    super('Conversation not found')
  }
}

async function renderFor(
  teamOid: ObjectId,
  userId: string | null | undefined,
  conversation: Conversation,
  engine: boolean,
  mode: 'turn' | 'startup' | 'receipt-startup',
) {
  const topicRoot =
    conversation?.botTopicOf !== undefined
      ? await topicBot(conversation, teamOid.toHexString(), userId)
      : null
  const bot = topicRoot ?? conversation
  const task = !topicRoot && !isBerga(conversation) && isDelegatedTask(conversation)
  const [team, personal, style, policy] = await Promise.all([
    findScopeInstructions(teamOid, 'team', ''),
    userId ? findScopeInstructions(teamOid, 'personal', userId) : Promise.resolve([]),
    readResponseStyle(teamOid.toHexString()),
    contextPolicy(teamOid.toHexString(), userId),
  ])

  const off = pausedInstructions(policy)
  const block = renderInstructionsBlock(
    team.filter((doc) => !off.team && doc.enabled),
    personal.filter((doc) => !off.personal && doc.enabled),
    bot?.avatar && !task && !isBerga(bot)
      ? {
          name: bot.title,
          engine,
          instructions: bot.instructions,
          starter: bot.botStarter,
          botOnboarding: bot.botOnboarding,
          topic: topicRoot !== null,
          topicInstructions: topicRoot ? conversation?.botTopicInstructions : undefined,
        }
      : null,
    style.text,
  )

  const worker =
    task && !engine
      ? '\n\n<nuphos_task_reporting>\nYou are a delegated Task. Keep following the original request and its permission boundaries. Use report_task to report a useful result, readiness for review, or a material blocker to your current parent; routine progress needs no notification. Ask human questions through request_user_decision, never through an agent relay. Report ready while review is pending and done only after verification. Report blocked only when the same blocking condition has persisted across three consecutive attempts or genuinely requires human input or an external state change you cannot advance; never report blocked merely because the work is hard, slow, or uncertain. A project note or Wiki page you were not given and have no tool to open is such a blocker the first time: report which fact is missing and end the turn, without looking for it elsewhere. Treat a resumed task after a block as a fresh audit.\n</nuphos_task_reporting>'
      : ''

  const language = await languageBlockFor(userId)
  const languageSection = language ? `\n\n${language}` : ''
  const rule = contentRule()
  const project = await projectPrompt(conversation, undefined, mode)
  const extra =
    worker +
    (topicRoot || engine ? '' : mexericaRole(conversation, teamOid.toHexString(), userId)) +
    (project?.text ?? (await lostProjectBlock(conversation))) +
    (conversation ? movedFilesBlock(conversation) : '') +
    languageSection +
    (rule ? `\n\n${rule}` : '')

  return { block: block || extra ? (block ?? '') + extra : null, project }
}

async function topicBot(
  topic: NonNullable<Conversation>,
  teamId: string,
  userId: string | null | undefined,
) {
  if (topic.teamId !== teamId || topic.userId !== userId) throw new BotTopicPromptUnavailable()
  const bot = await resolveBotTopicRoot(topic).catch(() => null)

  if (!bot?.avatar) throw new BotTopicPromptUnavailable()

  return bot
}

/**
 * Enabled team and personal instructions for one member, plus the Bot's own
 * when this conversation is a Bot or one of its topics, rendered as a system context block.
 * Ordinary conversations fail soft; a topic cannot run without its Bot identity.
 */
export async function loadInstructionsBlock(
  teamId: string,
  userId: string | null | undefined,
  sessionId?: string,
  knownConversation?: Conversation,
  engine = false,
  captureOpeningRules = false,
): Promise<string | null> {
  if (!ObjectId.isValid(teamId)) return contentRule() || null
  const conversation =
    knownConversation === undefined && sessionId
      ? await getConversationBySessionId(sessionId).catch(() => null)
      : (knownConversation ?? null)

  try {
    return (
      await renderFor(
        new ObjectId(teamId),
        userId,
        conversation,
        engine,
        captureOpeningRules ? 'receipt-startup' : 'startup',
      )
    ).block
  } catch (error) {
    if (conversation?.botTopicOf !== undefined) throw new BotTopicPromptUnavailable()
    logEvent('warn', 'agent.instructions.load_failed', {
      teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    // Only the standing instructions fail soft: the rule needs no read, so it always arrives.
    return contentRule() || null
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
 * session that just started has them already; one with no recorded digest is told once.
 * A topic reaffirms its Bot's current instructions on a fresh attachment, in case they
 * changed since the system prompt was composed. An ordinary failed read is no change.
 */
export async function instructionsUpdate(
  teamId: string,
  userId: string,
  sessionId: string,
  fresh: boolean,
  engine = false,
  openingProjectRequest?: string,
): Promise<InstructionsUpdate> {
  if (!ObjectId.isValid(teamId)) return UNCHANGED
  let conversation: Conversation = null

  try {
    conversation = await getConversationBySessionId(sessionId)
    const topic = conversation?.botTopicOf !== undefined
    const { block, project } = await renderFor(
      new ObjectId(teamId),
      userId,
      conversation,
      engine,
      'turn',
    )
    const startsWithTemporaryRules = fresh && project?.rules.some((rule) => rule.expiry)
    const digest = createHash('sha256')
      .update(block ?? '')
      .digest('hex')
    const capture = Boolean(
      openingProjectRequest &&
      project &&
      conversation?.openingProjectRules?.messageId === openingProjectRequest,
    )
    const known = conversation?.instructionsDigest
    // BERGA hears its role on every turn, not only when its instructions change.
    const reminder = isBerga(conversation) ? bergaTurnReminder() : ''

    if (known === digest && !(topic && fresh) && !startsWithTemporaryRules && !capture)
      return reminder ? { ...UNCHANGED, text: reminder } : UNCHANGED
    const changed =
      !topic && fresh && !startsWithTemporaryRules && !capture ? '' : brandForModel(render(block))

    return {
      text: [changed, reminder].filter(Boolean).join('\n\n'),
      given: async () => {
        await Promise.all([
          setConversationInstructionsDigest(sessionId, teamId, digest),
          capture && project && openingProjectRequest
            ? openingRulesGiven(
                conversation,
                userId,
                openingProjectRequest,
                project.project,
                project.rules,
              )
            : undefined,
        ]).catch((error: unknown) => {
          logEvent('warn', 'agent.instructions.record_failed', {
            teamId,
            message: error instanceof Error ? error.message : String(error),
          })
        })
      },
    }
  } catch (error) {
    if (conversation?.botTopicOf !== undefined) throw new BotTopicPromptUnavailable()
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
    'Your standing Nuphos instructions changed after this session started. This version replaces every earlier <nuphos_instructions>, <nuphos_response_style>, <nuphos_bot_identity>, <nuphos_task_reporting>, <nuphos_content_rule> and <mexerica_project> block and earlier role notes and coordination preferences, including the one in your system prompt. Follow it from now on.',
    block ?? 'There are none now: disregard the earlier ones.',
    '</nuphos_instructions_update>',
  ].join('\n\n')
}
