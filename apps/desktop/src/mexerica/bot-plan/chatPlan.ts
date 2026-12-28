import { readPlan } from './plan.ts'

import type { PlanSnapshot } from './plan.ts'

/** The Bot's checklist in a private 1:1 chat, as the server projected it: steps only. */
export type BotChatPlan = ({ state: 'live' } | { state: 'ended'; after: string }) & PlanSnapshot

/**
 * What the server answered, read as defensively as any list tool's input: the
 * steps go through the same classification and masking as a Task's checklist,
 * and anything unreadable, empty or without its place under a post is no plan.
 * A server that predates the read answers an error, which never gets here.
 */
export function readBotChatPlan(value: unknown): BotChatPlan | null {
  const plan = (value as { plan?: unknown } | null | undefined)?.plan

  if (!plan || typeof plan !== 'object') return null
  const { state, items, after, partial } = plan as Record<string, unknown>
  const snapshot = readPlan({ todos: items, partial }, true)

  if (!snapshot || (!snapshot.items.length && !snapshot.partial)) return null
  if (state === 'live') return { state, ...snapshot }
  if (state === 'ended' && typeof after === 'string' && after) return { state, after, ...snapshot }

  return null
}
