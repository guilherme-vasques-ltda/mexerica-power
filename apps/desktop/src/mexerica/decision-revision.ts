// MEP-1782: an answer names the revision of the question the person read, so the server refuses it
// once the Bot changed that question. A server from before it lists none, and gets none.
import type { DecisionAnswer } from '../api/agent-chat-types'

export const atRevision = (
  answer: DecisionAnswer,
  shown: { revision?: number } | undefined,
): DecisionAnswer =>
  shown?.revision === undefined ? answer : { ...answer, revision: shown.revision }
