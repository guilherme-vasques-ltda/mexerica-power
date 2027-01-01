import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import {
  emptyStep,
  hasOtherGate,
  readsGateChanged,
  readsGateDraft,
  readsGatePatch,
} from './readsGate'
import { gateReadsSupportedQuery, peopleDatesQuery } from './readsGateClient'
import { TriggerReadsGateFields } from './TriggerReadsGateFields'

import type { AgentTrigger, UpdateAgentTriggerInput } from '../../api/agent-trigger-types'
import type { GateProblem, ReadsGateDraft } from './readsGate'

/**
 * The editor's "Check before waking": shown only for a scheduled Trigger on a server that announces
 * checks by reads, and only when no other kind of check is set (that one is left as it is).
 */
export function useReadsGateEditor(teamId: string, trigger: AgentTrigger, disabled: boolean) {
  const [baseline] = useState(() => readsGateDraft(trigger))
  const [draft, setDraft] = useState<ReadsGateDraft | null>(baseline)
  const [problem, setProblem] = useState<GateProblem>()
  const supported = useQuery(gateReadsSupportedQuery(teamId)).data === true
  const shown = supported && trigger.triggerType === 'cron' && !hasOtherGate(trigger)

  const peopleDates =
    useQuery(peopleDatesQuery(teamId, trigger.userId, shown && Boolean(trigger.targetSessionId)))
      .data === true

  return {
    shown,
    changed: shown && readsGateChanged(baseline, draft),
    reviewTrial(taskId: string): void {
      setProblem(undefined)
      setDraft({
        combine: 'any',
        consent: false,
        steps: [{ ...emptyStep('task_status'), target: taskId, to: 'completed' }],
      })
    },
    /** The save with the check added to it, or `null` when the person must fix the check first. */
    save(patch: UpdateAgentTriggerInput): UpdateAgentTriggerInput | null {
      if (!shown) return patch
      const result = readsGatePatch(baseline, draft)

      if (!result.problem) return { ...patch, ...result.patch }
      setProblem(result.problem)
      toast.error(
        result.problem === 'consent'
          ? t('Allow the reads to save this check.')
          : t('Fill in every step: ids must be valid and counts from 0 to 200.'),
      )

      return null
    },
    fields: shown ? (
      <TriggerReadsGateFields
        teamId={teamId}
        triggerId={trigger.id}
        peopleDates={peopleDates}
        userId={trigger.userId}
        draft={draft}
        problem={problem}
        disabled={disabled}
        paused={!trigger.enabled}
        removing={baseline !== null && draft === null}
        onChange={(next) => {
          setProblem(undefined)
          const changed =
            next &&
            readsGateChanged(draft && { ...draft, consent: false }, { ...next, consent: false })

          setDraft(
            next && changed && next.steps.some((step) => step.op === 'people_date')
              ? { ...next, consent: false }
              : next,
          )
        }}
      />
    ) : null,
  }
}
