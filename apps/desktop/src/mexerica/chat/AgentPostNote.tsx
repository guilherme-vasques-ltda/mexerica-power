import { WhyThisMessage } from '../bot-initiative/WhyThisMessage'
import { ChooseModelButton } from '../turn-failure/ChooseModelButton'

import type { AgentMessageMetadata } from '../../api/agent-types'

/** How the server names its post for a message the Agent's model may not get (chrome-extension/refusal-post.ts). */
const MODEL_REFUSAL = 'chrome-model-'

/** What goes under an Agent's post: how to choose another model, or why the post came. */
export function AgentPostNote({
  id,
  metadata,
  openBot,
}: {
  id: string
  metadata: AgentMessageMetadata
  openBot: () => void
}) {
  return id.startsWith(MODEL_REFUSAL) ? (
    <ChooseModelButton openBot={openBot} />
  ) : (
    <WhyThisMessage metadata={metadata} />
  )
}
