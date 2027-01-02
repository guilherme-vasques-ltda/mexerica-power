export type GroupBotPauseReceipt = { version: string; through: number; lead: string | null }

export type GroupBotPauseReview = {
  receipt: GroupBotPauseReceipt
  messages: { id: string; author: string; text: string; sentAt: string }[]
  more: boolean
}
