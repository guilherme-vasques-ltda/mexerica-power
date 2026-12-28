// Paid answers that take longer than a Bot's program waits. The call goes on in this server and the
// answer is kept here for a while, so what was paid for is not lost nor paid for twice.
import { randomUUID } from 'node:crypto'

import type { ToolResult } from '@/lib/mcp/protocol'

const KEPT_MS = 30 * 60_000

type Kept = { key: string; answer: Promise<ToolResult> }

const kept = new Map<string, Kept>()

/** The answer if it comes within `waitMs`, or null. */
export async function within(answer: Promise<ToolResult>, waitMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, waitMs))
  })

  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Keeps a running answer for the one conversation and person of `key`; returns its reference. */
export function keep(key: string, answer: Promise<ToolResult>): string {
  const ref = randomUUID()

  kept.set(ref, { key, answer })
  setTimeout(() => kept.delete(ref), KEPT_MS).unref()

  return ref
}

export function keptAnswer(key: string, ref: string): Promise<ToolResult> | null {
  const found = kept.get(ref)

  return found?.key === key ? found.answer : null
}
