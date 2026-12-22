// A PDF is read in a process of its own (MEP-892): a file made to exhaust memory or time ends that
// process, never the server. It gets no environment, so it holds none of the server's secrets.
import { fileURLToPath } from 'node:url'

import { PAGE_BREAK } from './snippet'
import { MAX_PER_ATTACHMENT_CHARS } from './types'

export const PDF_LIMITS = {
  bytes: 25 * 1024 * 1024,
  pages: 300,
  chars: MAX_PER_ATTACHMENT_CHARS,
  memoryKb: 600_000,
  cpuSeconds: 15,
  wallMs: 30_000,
} as const

// JSON escapes a character into six at most.
const MAX_ANSWER_BYTES = PDF_LIMITS.chars * 6 + 64 * 1024
const WORKER = fileURLToPath(new URL('./pdf-worker.ts', import.meta.url))
// Each limit in its own call: some shells take only one per call. One that fails reads nothing.
const LIMITED = 'ulimit -v "$1" && ulimit -t "$2" && ulimit -c 0 && shift 2 && exec nice -n 10 "$@"'

/** The stream's bytes, or null past `max`. */
export async function boundedBytes(
  stream: ReadableStream<Uint8Array>,
  max: number,
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = []
  let total = 0

  for await (const chunk of stream) {
    total += chunk.byteLength
    if (total > max) return null
    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

/** The PDF's text with its pages apart, or null when it has none that can be read. */
export async function readPdf(
  bytes: Uint8Array,
  signal?: AbortSignal,
  limits: { memoryKb: number; cpuSeconds: number; wallMs: number } = PDF_LIMITS,
): Promise<{ text: string; partial: boolean } | null> {
  if (bytes.byteLength > PDF_LIMITS.bytes) return null
  const child = Bun.spawn(
    [
      'sh',
      '-c',
      LIMITED,
      'sh',
      String(limits.memoryKb),
      String(limits.cpuSeconds),
      process.execPath,
      WORKER,
      String(PDF_LIMITS.pages),
      String(PDF_LIMITS.chars),
    ],
    {
      env: {},
      stdin: bytes,
      stdout: 'pipe',
      stderr: 'ignore',
      timeout: limits.wallMs,
      killSignal: 'SIGKILL',
      signal,
    },
  )

  try {
    const answer = await boundedBytes(child.stdout, MAX_ANSWER_BYTES)

    if (!answer || (await child.exited) !== 0) return null
    const { pages, partial } = JSON.parse(Buffer.from(answer).toString()) as {
      pages: string[] | null
      partial?: boolean
    }
    const text = pages?.join(PAGE_BREAK) ?? ''

    return text.trim() ? { text, partial: partial === true } : null
  } catch {
    return null
  } finally {
    child.kill('SIGKILL')
  }
}
