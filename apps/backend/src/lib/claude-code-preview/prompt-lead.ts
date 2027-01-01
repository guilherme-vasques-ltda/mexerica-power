// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { instructionsUpdate } from '@/lib/instructions/prompt'
import { CannotContinueError, handedOver, stepsOfNote } from '@/mexerica/limit-continuation/note'
import { citedTurnContext } from '@/mexerica/projects/agents/context'
import { projectDecisionContext } from '@/mexerica/projects/prompt'

import { backgroundWorkPrompt } from './background-work'
import { retractedPrompt } from './retracted-notice'

import type { PromptTurnArgs } from './prompt-turn-args'
import type { TeamSession } from './team-openab-runtime'

export async function promptLead(
  session: TeamSession,
  args: PromptTurnArgs,
  fresh: boolean,
  hasAttachments: boolean,
  putBack: (() => Promise<unknown>)[] = [],
) {
  // Mexerica (MEP-1981): Codex reads a command only in the prompt's first block, so a compaction goes
  // alone; what the lead would say stays pending for the next message.
  if (args.compaction || args.publicSearchRevision || args.engineTopicRelay?.scope === 'answer')
    return { lead: '' }
  const decisions =
    args.turnOrigin === 'user' &&
    args.turnHuman === true &&
    args.conversationOwnerUserId === args.userId
      ? await projectDecisionContext(args.teamId, args.userId, args.conversationId).catch(() => '')
      : ''
  // Mexerica (MEP-2961): other Agents in a project's conversation.
  const cited = await citedTurnContext(args.conversationId, args.userId, putBack).catch(() => '')
  // Read standing rules after decision lookup so a slow lookup cannot hold a dated rule past midnight.
  const update = await instructionsUpdate(
    args.teamId,
    args.userId,
    args.conversationId,
    fresh,
    session.endpoint.provider === 'mexerica-engine',
    args.openingProjectRequest,
  )
  const work = await backgroundWorkPrompt(session, args, putBack)

  const said = `${args.message}\n${args.text}`

  if (args.continuesCutTurn && work.lost === 'session_lost' && !handedOver(said))
    throw new CannotContinueError(stepsOfNote(said))
  // The lead ends with the current message's header, nearest its words.
  const lead = [
    hasAttachments
      ? 'Attached files are already on this runtime. Use your native image/file reading tools to inspect them before answering.'
      : '',
    await retractedPrompt(session, work.lost === 'session_lost', putBack),
    session.endpoint.provider === 'codex' ? '' : update.text,
    decisions,
    cited,
    work.message,
  ]
    .filter(Boolean)
    .join('\n\n')

  return { lead, instructions: update.text, given: () => update.given() }
}
