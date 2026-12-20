/** What a channel post sends as `replyTo`: either a post id or a selected excerpt. */
export type ChannelReplyPayload = string | { messageId: string; text?: string }
