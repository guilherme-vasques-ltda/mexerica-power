import type { postAsAgent } from '@/lib/agent/channel-chat'

type PostAsAgent = typeof postAsAgent

let post: PostAsAgent | undefined

/** channel-chat hands its poster over when it loads, so the guest MCP needs no import of it. */
export function installGuestPost(fn: PostAsAgent) {
  post = fn
}

export function guestPost(): PostAsAgent {
  if (!post) throw new Error('The chat is not ready yet.')

  return post
}
