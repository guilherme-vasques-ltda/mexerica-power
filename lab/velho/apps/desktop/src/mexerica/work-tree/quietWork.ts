import { useSyncExternalStore } from 'react'

import { t } from '../../i18n/index.ts'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates.ts'

import { workAge } from './workAge.ts'

const QUIET_MS = 10 * 60_000

/** That running work has shown nothing new for a while; an older server never says when it did. */
export function quietText(changedAt: string | undefined, now: number): string | undefined {
  const quiet = changedAt ? now - Date.parse(changedAt) : 0

  return quiet >= QUIET_MS ? t('No news for {time}', { time: workAge(changedAt, now) }) : undefined
}

export function useQuietText(sessionId: string | undefined, now: number): string | undefined {
  const read = () => {
    const state = runtimeStateOf(sessionId)

    return state?.state === 'active' ? state.changedAt : undefined
  }

  return quietText(useSyncExternalStore(subscribeRuntimeStates, read, read), now)
}
