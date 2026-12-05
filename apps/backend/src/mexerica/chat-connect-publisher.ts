import type { ChatAnswerDeps } from './chat-connect-answer'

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
