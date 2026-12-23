// MEP-1739: the one message that asks a Bot for the answer its last turn did not write.
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const EMPTY_REPLY_SENDER = 'mexerica:empty-reply'

const PREFIX = 'empty-reply-'

/** One per message a person sent: a second delivery, on any replica, is the same message. */
export const emptyReplyNoteId = (openingId: string) => `${PREFIX}${openingId}`

export const openingOfNote = (noteId: string) => noteId.slice(PREFIX.length)

type Noted = Pick<PendingUserMessage, 'source' | 'metadata'>

/** A stored message may predate or lack its metadata, so nothing is assumed of its shape. */
export const isEmptyReplyNote = (message: Noted) =>
  message.source === 'agent.resource' && message.metadata?.sender?.id === EMPTY_REPLY_SENDER

/** What the Bot reads, after the line people see. */
export const EMPTY_REPLY_INSTRUCTION = [
  'Your last turn here did work but ended without a written answer, so the person who asked sees none.',
  'Write that answer now, in their language, from what you already did and found.',
  'Do not run, repeat or undo any action and do not start new work: call a tool only to read a result you no longer have.',
  'If something failed or is unfinished, say so plainly. You are asked only once.',
].join(' ')
