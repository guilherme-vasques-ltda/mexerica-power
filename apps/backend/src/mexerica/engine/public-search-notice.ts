import type { MessageMetadata } from '@/lib/agent/message-metadata'

const prefix = 'mexerica:public-search:'
const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u

export const publicSearchNoticeId = (channelId: string, messageId: string) =>
  `${prefix}${channelId}:${messageId}`

export function isPublicSearchNotice(value: MessageMetadata | undefined) {
  return (
    value?.source === 'agent.resource' &&
    value.sender.type === 'system' &&
    value.sender.id.startsWith(prefix)
  )
}

export function publicSearchNotice(value: MessageMetadata | undefined) {
  if (!value || !isPublicSearchNotice(value)) return
  const [channelId, messageId, ...rest] = value.sender.id.slice(prefix.length).split(':')

  if (channelId && messageId && !rest.length && id.test(channelId) && id.test(messageId))
    return { channelId, messageId }
}
