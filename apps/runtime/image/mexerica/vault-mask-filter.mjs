// The filter a shell's output runs through while a Vault item is open (runtime-guard.sh): bytes
// pass as they are, except a Vault value, which becomes [vault:NAME]. It holds back only the
// last few characters a value could still be finishing in, and only for a moment.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { applySpans, loadMasks, maskSpans } from './vault-mask.mjs'

/** How long a held tail waits for more output before it goes out as it is. */
export const IDLE_FLUSH_MS = 200

/**
 * A stream masker: `push` returns what can go out now, `end` the rest. Text is read as
 * latin1, one character per byte, so binary output comes back byte for byte.
 */
export function streamMasker(masks) {
  let held = ''
  const keep = masks ? masks.longest - 1 : 0

  return {
    push(chunk) {
      const text = held + chunk
      const spans = maskSpans(masks, text)
      let cut = Math.max(0, text.length - keep)

      // A value that started before the cut and ended after it goes out whole.
      for (const span of spans) if (span.start < cut && span.end > cut) cut = span.end
      held = text.slice(cut)

      return applySpans(
        text.slice(0, cut),
        spans.filter((span) => span.end <= cut),
      )
    },
    end() {
      const rest = held

      held = ''

      return applySpans(rest, maskSpans(masks, rest))
    },
  }
}

function run() {
  let masks = null

  try {
    masks = loadMasks(readFileSync(process.env.MEXERICA_VAULT_MASKS ?? '', 'utf8'))
  } catch {
    // Without readable prints the output passes untouched.
  }
  const stream = streamMasker(masks)
  let timer
  const write = (text) => text && process.stdout.write(Buffer.from(text, 'latin1'))

  process.stdin.on('data', (chunk) => {
    clearTimeout(timer)
    write(stream.push(chunk.toString('latin1')))
    timer = setTimeout(() => write(stream.end()), IDLE_FLUSH_MS)
  })
  process.stdin.on('end', () => {
    clearTimeout(timer)
    write(stream.end())
  })
  // A reader that went away (`| head`) ends the filter quietly.
  process.stdout.on('error', () => process.exit(0))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run()
