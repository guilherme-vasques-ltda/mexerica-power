import { uid } from '../../components/agent/panel/stall.ts'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

import { pickPlanFirst } from './pick.ts'
import { preparePlanCopy } from './prepare.ts'
import { planRefusal } from './refusal.ts'

import type { RuntimeInstance } from '../../types/runtime.ts'
import type { PlanWorkspace } from './prepare.ts'

let preparing = false

/** Starts a request in a copy of its project, or says why it did not start; the draft then stays. */
export async function startWithPlan<R extends RuntimeInstance | null | undefined>({
  teamId,
  folder,
  runtime,
  current,
  start,
}: {
  teamId: string | null | undefined
  folder: string | null | undefined
  runtime: R
  current: (runtimeId: string) => boolean
  start: (runtime: R, prepared: PlanWorkspace) => boolean | Promise<boolean>
}): Promise<boolean> {
  if (preparing || !teamId || runtime?.status !== 'active') return false
  preparing = true
  try {
    const copy = await preparePlanCopy(teamId, folder, runtime.id, uid())

    if (typeof copy === 'string') {
      toast.error(t('The request did not start'), planRefusal(copy))

      return false
    }
    if (!current(runtime.id)) return false
    const started = await start(runtime, copy)

    if (started) pickPlanFirst(false)

    return started
  } finally {
    preparing = false
  }
}
