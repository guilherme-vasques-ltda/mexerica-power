// Paid answers that take longer than a Bot's program waits. The call goes on in this server and the
// answer is kept for a while, for any server to read, so what was paid for is not lost nor paid twice.
import { randomUUID } from 'node:crypto'

import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { toolError } from '@/lib/mcp/protocol'
import { keepShared, readShared } from '@/mexerica/shared-memory'

import type { ToolResult } from '@/lib/mcp/protocol'

const KEPT_MS = 30 * 60_000

/** A server that died leaves its call unanswered: past this nobody waits for it. */
const RUNNING_MS = 6 * 60_000
const POLL_MS = 1_000

type Shared = { key: string; answer?: ToolResult }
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
  const shared = (value: Shared, ttlMs: number) => keepShared(`treg:${ref}`, value, ttlMs)

  // A server that is stopping lets an answer about to arrive be kept.
  void trackAgentProducer(async () => {
    await shared({ key }, RUNNING_MS)
    await shared({ key, answer: await answer }, KEPT_MS)
  }).catch(() => undefined)

  return ref
}

export function keptAnswer(key: string, ref: string): Promise<ToolResult> | null {
  const found = kept.get(ref)

  return found?.key === key ? found.answer : null
}

/** The answer kept by this server or another, or null. In an object, since it may still be coming. */
export async function keptAnywhere(
  key: string,
  ref: string,
  { here = true, pollMs = POLL_MS } = {},
): Promise<{ answer: Promise<ToolResult> } | null> {
  const mine = here ? keptAnswer(key, ref) : null

  if (mine) return { answer: mine }
  const read = () => readShared<Shared>(`treg:${ref}`)
  const first = await read()

  if (first?.key !== key) return null
  const follow = async () => {
    for (let found: Shared | null = first; found; found = await read()) {
      if (found.answer) return found.answer
      await new Promise((resolve) => setTimeout(resolve, pollMs))
    }

    return toolError(GONE)
  }

  return { answer: follow() }
}

export const GONE =
  'treg_answer_gone: this result is no longer here. The use may have been charged, so do not repeat it. Tell the person to check the usage in Treg first.'
