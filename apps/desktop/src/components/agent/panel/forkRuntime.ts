// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../../i18n/index.ts'

import type { AgentConversationDetail } from '../../../api'
import type { RuntimeInstance } from '../../../types/runtime'
import type { PanelCtx } from './ctx'
import type { Tab } from './model'

/** What a new task would start on right now, as the home page picks it. */
export type NewTaskRuntime = Pick<
  PanelCtx,
  'newConversationRuntime' | 'runtimeInstancesError' | 'runtimeInstancesLoading'
>

const POLL_MS = 100
const WAIT_MS = 20_000

/**
 * The runtime the caller's own new task would start on, or why there is none.
 * A fork can be asked for before the team's runtimes have loaded, so it waits for them.
 */
export async function callersRuntime(
  read: () => NewTaskRuntime,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<{ runtime: RuntimeInstance } | { refusal: string }> {
  for (let waited = 0; read().runtimeInstancesLoading && waited < WAIT_MS; waited += POLL_MS)
    await wait(POLL_MS)
  const { newConversationRuntime, runtimeInstancesError, runtimeInstancesLoading } = read()

  if (newConversationRuntime) return { runtime: newConversationRuntime }
  if (runtimeInstancesError || runtimeInstancesLoading)
    return { refusal: t('Could not load runtimes') }

  return { refusal: t('Connect a runtime in Settings → Computers to get started.') }
}

export type ForkRuntime = Pick<Tab, 'agentRuntime' | 'runtimeId' | 'runtimeLabel'>

/** The source's runtime when it is the caller's own; otherwise the one their new task starts on. */
export async function forkRuntime(
  detail: AgentConversationDetail,
  newTaskRuntime: () => NewTaskRuntime,
): Promise<ForkRuntime | { refusal: string }> {
  if (detail.isOwner !== false) {
    return {
      agentRuntime: detail.agentRuntime,
      runtimeId: detail.runtimeId,
      runtimeLabel: detail.runtimeLabel,
    }
  }
  const own = await callersRuntime(newTaskRuntime)

  if ('refusal' in own) return own

  return {
    agentRuntime: own.runtime.provider,
    runtimeId: own.runtime.id,
    runtimeLabel: own.runtime.label,
  }
}
