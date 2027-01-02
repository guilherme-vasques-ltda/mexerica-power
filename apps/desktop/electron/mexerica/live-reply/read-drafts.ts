import { parseSseEvent } from '../../agent/stream-errors.ts'

import type { PostDraftEvent } from '../../../shared/mexerica/post-draft.ts'

const DRAFT = 'data: {"type":"post-draft"'

/** Reads a turn's stream for its post drafts alone; false when the connection was cut half way. */
export async function readPostDrafts(
  body: ReadableStream<Uint8Array>,
  streamId: string,
  show: (event: PostDraftEvent) => void,
): Promise<boolean> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''

  for (;;) {
    const read = await reader.read().catch((error: unknown) => {
      if (error instanceof Error && error.name === 'AbortError') throw error

      return undefined
    })

    if (!read) return false
    if (read.done) return true
    buffer += read.value
    for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
      const event = buffer.slice(0, end)

      buffer = buffer.slice(end + 2)
      if (event.startsWith(DRAFT)) show({ ...(parseSseEvent(event) as PostDraftEvent), streamId })
    }
  }
}
