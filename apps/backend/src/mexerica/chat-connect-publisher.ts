import { releaseSettingsCard } from './chat-settings/release'

export { releaseSettingsCard }

import type { ChatAnswerDeps } from './chat-connect-answer'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'

type Publish = ChatAnswerDeps['publish']

let publisher: Publish | null = null

/**
 * Set where decisions are answered, so a Mexerica Plugins card's verified answer goes through the
 * same answer as any other card without these routes importing it.
 */
export function setChatConnectPublisher(publish: Publish | null): void {
  publisher = publish
}

export function chatConnectPublisher(): Publish | null {
  return publisher
}

/**
 * A Mexerica Plugins card takes words only from the server, once it checked them; an older app
 * still answers it by picking one of its options. A settings card so answered first takes its
 * proposal down, and is refused while an authorized change runs.
 */
export async function chatConnectAnswerRefused(
  request: { mexericaConnect?: unknown; mexericaSettings?: unknown; options?: string[] },
  answer: DecisionAnswer,
  verified?: true,
): Promise<boolean> {
  if ((request.mexericaConnect === undefined && request.mexericaSettings === undefined) || verified)
    return false
  const picked = answer.choices ?? []

  return (
    answer.text !== undefined ||
    answer.questions !== undefined ||
    picked.length !== 1 ||
    !request.options?.includes(picked[0]!) ||
    !(await releaseSettingsCard(request))
  )
}
