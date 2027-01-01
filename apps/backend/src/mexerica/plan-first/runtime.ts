// The lock inside the AI's own program. The server turns it on for the session and starts nothing on
// a runtime that does not say it has it: an older app would run the request with no lock at all.
import { runtimeBuildInfo } from '@/lib/claude-code-preview/openab-acp-runtime-meta'
import { AppError } from '@/lib/errors'

import { planLocks } from './lock'
import { planFirstOf } from './state'

import type { PlanFirst } from './state'

export const PLAN_FIRST_ENV = 'MEXERICA_PLAN_FIRST'
export const PLAN_FIRST_MARK = 'mexerica-plan-first.1'

const PROVIDERS: ReadonlySet<string> = new Set(['claude-code', 'codex', 'opencode', 'pi'])

export const planFirstProvider = (provider: string | undefined): boolean =>
  provider !== undefined && PROVIDERS.has(provider)

export async function planFirstEnv(
  sessionId: string,
  read = planFirstOf,
): Promise<Record<string, string>> {
  return planLocks(await read(sessionId)) ? { [PLAN_FIRST_ENV]: '1' } : {}
}

export async function assertPlanLockArmed(
  plan: PlanFirst | undefined,
  provider: string | undefined,
  env: Record<string, string> | undefined,
  initialize: () => Promise<Record<string, unknown>>,
): Promise<void> {
  if (!planLocks(plan)) return
  const armed =
    planFirstProvider(provider) &&
    env?.[PLAN_FIRST_ENV] === '1' &&
    runtimeBuildInfo(await initialize())
      .adapterVersion?.split('+')
      .includes(PLAN_FIRST_MARK)

  if (!armed)
    throw new AppError(
      409,
      'plan_first_unavailable',
      'This computer cannot hold changes until you approve the plan. Update Mexerica on it, or send the request without seeing the plan first.',
    )
}
