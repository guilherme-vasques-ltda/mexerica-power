import { normalizePlan } from './plan.ts'

import type { PlanItem } from './plan.ts'

/** The Bot's checklist in a private 1:1 chat, as the server projected it: steps only. */
export type BotChatPlan =
  { state: 'live'; items: PlanItem[] } | { state: 'ended'; items: PlanItem[]; after: string }

/**
 * What the server answered, read as defensively as any list tool's input: the
 * steps go through the same classification and masking as a Task's checklist,
 * and anything unreadable, empty or without its place under a post is no plan.
 * A server that predates the read answers an error, which never gets here.
 */
export function readBotChatPlan(value: unknown): BotChatPlan | null {
  const plan = (value as { plan?: unknown } | null | undefined)?.plan

  if (!plan || typeof plan !== 'object') return null
  const { state, items, after } = plan as { state?: unknown; items?: unknown; after?: unknown }
  const steps = normalizePlan({ todos: items })

  if (!steps?.length) return null
  if (state === 'live') return { state, items: steps }
  if (state === 'ended' && typeof after === 'string' && after) return { state, items: steps, after }

  return null
}
