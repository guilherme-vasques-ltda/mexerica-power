import type { githubPullState } from '@/lib/agent/resource-webhook'

export function pullStateSet(pullState: NonNullable<ReturnType<typeof githubPullState>>) {
  return {
    state: pullState.state,
    draft: pullState.draft,
    ...(pullState.state === 'open' ? {} : { health: null }),
    ...(pullState.mergedAt ? { mergedAt: pullState.mergedAt } : {}),
  }
}
