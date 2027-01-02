import { createHash } from 'node:crypto'

import type { MessageMetadata } from './message-metadata'

/** Give an accepted input a stable identity before it can be queued or retried. */
export function questionChainStart(metadata: Pick<MessageMetadata, 'source'>, id: string) {
  return createHash('sha256')
    .update(JSON.stringify([metadata.source, id]))
    .digest('hex')
}

export function startQuestionChain(metadata: MessageMetadata, id: string): MessageMetadata {
  return { ...metadata, startsQuestionChain: [questionChainStart(metadata, id)] }
}
