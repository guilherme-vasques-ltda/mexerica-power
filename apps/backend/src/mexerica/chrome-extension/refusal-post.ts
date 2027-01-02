// Why an Agent did not answer in a chat, said there: a refusal before the model leaves no trace in the
// run, which is where the apps look for one. It wakes no other Agent, so two of them never answer each
// other's refusal, and it comes once for each message of a person.
import { agentMessages } from '@/lib/agent/db/shared'

import { postAgentNote } from '../agent-note'

import { chromeCopy } from './model-refusal'

/** The Desktop knows the post by it (AgentPostNote.tsx), and offers the model list there. */
export const REFUSAL_POST = 'chrome-model-'

export async function postModelRefusal(
  channelId: string,
  agentId: string,
  code: string,
): Promise<void> {
  await postAgentNote(
    channelId,
    agentId,
    async ({ sessionId, userId }) => {
      const asked = await agentMessages().findOne(
        { sessionId, userId, 'metadata.sender.type': 'user' },
        { projection: { messageId: 1 }, sort: { index: -1 } },
      )

      return `${REFUSAL_POST}${agentId}-${asked?.messageId ?? 'start'}`
    },
    (language) => chromeCopy(code, language),
  )
}
