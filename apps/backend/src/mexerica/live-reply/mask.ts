import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { redactTokenShapes } from '@/lib/secrets/scan'
import { scanView } from '@/lib/secrets/scan-view'
import { pendingKeyStart } from '@/mexerica/secrets/pending-key'

const BLOCK_START = /^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/
const BLOCK_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/

/**
 * The text so far, masked as the stored post will be (transcript-message-writes.ts). A word that
 * may be the start of a key waits for its end, so no part of one is ever shown.
 */
export async function maskedSoFar(raw: string, done = false): Promise<string> {
  const text = done ? raw : raw.slice(0, settledEnd(raw))

  return (await redactTokenShapes(redactSignedTokens(text))).trimStart()
}

/** Where the text that no later piece can turn into a key ends. */
function settledEnd(raw: string): number {
  // The scanner reads through invisible characters, so a key split by one is still one word.
  const view = scanView(raw)

  if (!view) return heldFrom(raw)
  const from = heldFrom(view.text)

  return Math.min(heldFrom(raw), view.toOriginal([from, from])[0])
}

function heldFrom(text: string): number {
  // A private key block waits for its last line, however long it is and whatever is inside.
  const at = text.lastIndexOf('-----BEGIN ')
  const block = at < 0 ? '' : text.slice(at)
  let end = pendingKeyStart(text)

  if (BLOCK_START.test(block) && !BLOCK_END.test(block)) end = Math.min(end, at)
  while (end > 0 && /[!-~]/.test(text[end - 1]!)) end -= 1

  // Holding a word back can leave a key open again, such as a block without its last line's end.
  return end < text.length ? heldFrom(text.slice(0, end)) : end
}
