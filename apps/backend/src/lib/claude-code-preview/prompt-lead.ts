// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { instructionsUpdate } from '@/lib/instructions/prompt'
import { projectDecisionContext } from '@/mexerica/projects/prompt'

import { backgroundWorkPrompt } from './background-work'
import { retractedPrompt } from './retracted-notice'

import type { PromptTurnArgs } from './prompt-turn-args'
import type { TeamSession } from './team-openab-runtime'

const VERIFY_SAVED_DECISION =
  'If earlier messages or summaries include a saved decision, verify its current version at an authorized source before relying on it. If you cannot verify it, leave its earlier details out of your reply and actions.'

export async function promptLead(
  session: TeamSession,
  args: PromptTurnArgs,
  fresh: boolean,
  hasAttachments: boolean,
) {
  // Mexerica (MEP-1981): Codex reads a command only in the prompt's first block, so a compaction goes
  // alone; what the lead would say stays pending for the next message.
  if (args.compaction || args.publicSearchRevision || args.engineTopicRelay?.scope === 'answer')
    return { lead: '' }
  const decisions =
    args.turnOrigin === 'user' &&
    args.turnHuman === true &&
    args.conversationOwnerUserId === args.userId
      ? await projectDecisionContext(args.teamId, args.userId, args.conversationId).catch(
          () => VERIFY_SAVED_DECISION,
        )
      : ''
  // Read standing rules after decision lookup so a slow lookup cannot hold a dated rule past midnight.
  const update = await instructionsUpdate(
    args.teamId,
    args.userId,
    args.conversationId,
    fresh,
    session.endpoint.provider === 'mexerica-engine',
    args.openingProjectRequest,
  )
  // The lead ends with the current message's header, nearest its words.
  const lead = [
    hasAttachments
      ? 'Attached files are already on this runtime. Use your native image/file reading tools to inspect them before answering.'
      : '',
    await retractedPrompt(session, fresh),
    session.endpoint.provider === 'codex' ? '' : update.text,
    decisions,
    await backgroundWorkPrompt(session, fresh, args),
  ]
    .filter(Boolean)
    .join('\n\n')

  return { lead, instructions: update.text, given: () => update.given() }
}
