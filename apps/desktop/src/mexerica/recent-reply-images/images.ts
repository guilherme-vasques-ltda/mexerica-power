import type { AgentPersistedMessage } from '../../api/agent-types'

export type DisplayedImage = {
  key: string
  postId: string
  source: string
  label: string
  trigger: HTMLButtonElement
  expiresAt: number
  visible: boolean
}

// A Markdown or HTML element cannot register itself as a rendered transfer.
const registered = new WeakSet<HTMLElement>()

export function registerReplyImage(element: HTMLElement | null) {
  if (element) registered.add(element)
}

export const isRegisteredReplyImage = (element: HTMLElement) => registered.has(element)

/** Only posts from this Agent since the known start of its current turn. */
export function replyPostIds(
  messages: readonly AgentPersistedMessage[],
  agent: string,
  since: number,
) {
  return new Set(
    messages.flatMap((message) => {
      const metadata = message.metadata

      return metadata?.sender.type === 'agent' &&
        metadata.sender.id === agent &&
        Date.parse(metadata.sentAt) >= since &&
        !metadata.botTopicRelay &&
        !message.stoppedByUser
        ? [message.id]
        : []
    }),
  )
}

export function overlaps(a: DOMRectReadOnly, b: DOMRectReadOnly): boolean {
  return (
    a.width > 0 &&
    a.height > 0 &&
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top
  )
}

/** Any displayed copy suppresses the shortcut, including repeated uses of the same file. */
export function pickImages(images: readonly DisplayedImage[], dismissed: ReadonlySet<string>) {
  const blocked = new Set(dismissed)
  const selected: DisplayedImage[] = []

  for (const image of images) if (image.visible) blocked.add(image.key)
  for (const image of images.toReversed()) {
    if (blocked.has(image.key)) continue
    blocked.add(image.key)
    selected.push(image)
    if (selected.length === 3) break
  }

  return selected
}
