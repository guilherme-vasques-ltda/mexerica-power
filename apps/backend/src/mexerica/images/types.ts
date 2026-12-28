// An image order, and what keeping it takes (MEP-1599).
import type { ImageTerms } from './fal'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

/**
 * waiting (the card is open) → sending (confirmed, before anything leaves) → running (fal.ai gave
 * an id) → ready. `uncertain` is final: nobody knows what fal.ai did, so nothing is sent again.
 */
export type ImageOrderState =
  'waiting' | 'sending' | 'running' | 'ready' | 'failed' | 'canceled' | 'uncertain'

export type ImageProblem =
  /** A newer card of the same Bot took its place. */
  | 'replaced'
  /** The key or the Bot's permission was taken away. */
  | 'revoked'
  | 'key_refused'
  | 'refused'
  /** Nothing left this server. */
  | 'unreachable'
  /** fal.ai's safety check held the image back. */
  | 'blocked'
  | 'bad_file'
  | 'no_space'
  /** fal.ai took the order, and its result could not be read in time. */
  | 'lost'

/** A file of the Bot's own private files. */
export type ImageFile = { id: string; name: string; type: string }

export type ImageOrder = ImageTerms & {
  _id: string
  /** The conversation and turn that asked. */
  sessionId: string
  turnKey: string
  digest: string
  state: ImageOrderState
  problem?: ImageProblem
  /** Set before the request leaves, and taken back when it surely was not accepted. */
  sentAt?: Date
  requestId?: string
  file?: ImageFile
  verifiedFileId?: string
  leaseId?: string
  leaseUntil?: Date
  createdAt: Date
  /** The card can be confirmed until then. */
  expiresAt: Date
  updatedAt: Date
  purgeAt: Date
}

export type ImageEnd = {
  state: 'ready' | 'failed' | 'canceled' | 'uncertain'
  problem?: ImageProblem
  /** The request surely was not accepted, so it cannot have been charged. */
  unsent?: true
  file?: ImageFile
}

export type ImageOrderStore = {
  /** False when the turn already asked for one. Older open cards of the Bot are closed. */
  create(order: ImageOrder): Promise<boolean>
  get(id: string): Promise<ImageOrder | null>
  /** Takes an open card for sending; only one caller ever gets it. */
  claim(id: string, digest: string, now: Date, leaseUntil: Date): Promise<ImageOrder | null>
  /** Keeps the id fal.ai gave, unless the order was canceled meanwhile. */
  accepted(id: string, requestId: string, now: Date): Promise<ImageOrder | null>
  /** Ends an order still in one of `from`, held by `leaseId` when given. */
  end(
    id: string,
    from: ImageOrderState[],
    end: ImageEnd,
    now: Date,
    leaseId?: string,
  ): Promise<ImageOrder | null>
  /** Takes a running order to ask about it, for one server at a time. */
  lease(id: string, now: Date, until: Date): Promise<ImageOrder | null>
  release(id: string, leaseId: string, now: Date): Promise<void>
  /** Keeps the file being saved after verification, so a restart can safely reuse it. */
  savingVerified(id: string, leaseId: string, file: ImageFile): Promise<boolean>
  /** Orders whose sender stopped half way become uncertain. */
  strand(now: Date): Promise<number>
  /** Running orders nobody is asking about. */
  due(now: Date): Promise<string[]>
}

export type ImageChoiceStore = {
  bots(userId: string): Promise<string[]>
  allowBot(userId: string, botId: string, allowed: boolean): Promise<void>
}

export type ImageUsageStore = {
  /** Takes one image of the Bot's day, or false once the day's limit is spent. */
  reserve(bot: StorageBot, day: string, limit: number): Promise<boolean>
  /** Gives it back, when nothing was accepted. */
  release(bot: StorageBot, day: string): Promise<void>
}
