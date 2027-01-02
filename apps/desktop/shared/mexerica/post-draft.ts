/** What the backend tells of the post a Bot is writing (backend mexerica/live-reply/reader.ts). */
export type PostDraftEvent =
  | ({ type: 'post-draft'; streamId: string; id: string; channelId: string } & (
      { from: number; text: string; whole?: true } | { end: 'posted' | 'dropped' }
    ))
  /** Nothing more comes from this turn; `ended` when the turn itself ended, not the connection. */
  | { type: 'stream-over'; streamId: string; ended: boolean }
