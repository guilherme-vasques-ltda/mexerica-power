import type { readChannelMessages } from './db/channels'

export function channelPage(page: Awaited<ReturnType<typeof readChannelMessages>>): string {
  const files = page.messages.some((message) => message.uploads)

  return JSON.stringify(
    {
      ...page,
      messages: page.messages.map(({ uploads, ...message }) =>
        uploads
          ? {
              ...message,
              files: uploads.length,
              getFiles: { tool: 'channel_read', before: message.index + 1, limit: 1 },
            }
          : message,
      ),
      note:
        [
          page.note,
          files &&
            'The files of these posts are not on this runtime yet: before answering, call channel_read with the getFiles arguments of each post that has files. A call without them returns only newer posts, never these files.',
          page.more && 'More was posted: call channel_read for the rest.',
        ]
          .filter(Boolean)
          .join(' ') || undefined,
    },
    null,
    2,
  )
}
