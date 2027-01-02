// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import { BookOpen } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { ruleDecisionMessage, ruleErrorMessage, ruleSuggestMessage } from './autopilot-notices'
import { AutopilotRuleSection } from './AutopilotRuleCard'
import { answerAutopilotRule, suggestAutopilotRules } from './client'
import { bergaKeys } from './queries'

import type { AutopilotRule, AutopilotRuleDecision, AutopilotRulesList } from './contract'

function RulesEmptyOrPaused({
  memoryPaused,
  isEmpty,
}: {
  memoryPaused: boolean
  isEmpty: boolean
}) {
  if (memoryPaused) {
    return (
      <p className="rounded bg-surface px-2 py-1.5 text-secondary">
        {t(
          'Memory learning is paused. Resume it in memory settings to suggest new rules from your private tasks.',
        )}
      </p>
    )
  }
  if (!isEmpty) return null

  return (
    <p className="text-secondary">
      {t(
        'No operational rules yet. Scan your recent private tasks to suggest rules you can review and enable.',
      )}
    </p>
  )
}

export function AutopilotRulesPanel({
  teamId,
  userId,
  data,
  isPending,
  isError,
  onRetry,
  onStatus,
  onOpenSession,
}: {
  teamId: string
  userId: string
  data?: AutopilotRulesList
  isPending: boolean
  isError: boolean
  onRetry: () => void
  onStatus: (message: string) => void
  onOpenSession: (sessionId: string) => void
}) {
  const suggest = useMutation(
    {
      mutationFn: () => suggestAutopilotRules(teamId, locale),
      networkMode: 'always',
      onSuccess: (result) => {
        queryClient.setQueryData(bergaKeys.autopilotRules(teamId, userId), {
          rules: result.rules,
          maxEnabled: result.maxEnabled,
          memoryPaused: result.memoryPaused,
        })
        const message = ruleSuggestMessage(result.suggested)

        onStatus(message)
        if (result.suggested > 0) toast.success(message)
        else toast.info(message)
      },
      onError: (error) => {
        const message = ruleErrorMessage(error, t('Could not suggest operational rules.'))

        onStatus(message)
        toast.error(message)
        void queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotRules(teamId, userId) })
      },
    },
    queryClient,
  )

  const answer = useMutation(
    {
      mutationFn: ({ rule, decision }: { rule: AutopilotRule; decision: AutopilotRuleDecision }) =>
        answerAutopilotRule(teamId, rule, decision),
      networkMode: 'always',
      onSuccess: (_result, vars) => {
        const message = ruleDecisionMessage(vars.decision)

        onStatus(message)
        toast.info(message)
        void queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotRules(teamId, userId) })
      },
      onError: (error) => {
        const message = ruleErrorMessage(error, t('Could not update operational rule.'))

        onStatus(message)
        toast.error(message)
        void queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotRules(teamId, userId) })
      },
    },
    queryClient,
  )

  if (isPending && !data) {
    return (
      <p role="status" className="text-[12.5px] text-secondary">
        {t('Loading…')}
      </p>
    )
  }
  if (isError && !data) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-line-control/70 p-2.5 text-[12.5px] text-secondary">
        <span>{t('Could not load operational rules.')}</span>
        <Button size="xs" variant="secondary" onClick={onRetry}>
          {t('Retry')}
        </Button>
      </div>
    )
  }

  const rules = data?.rules ?? []
  const maxEnabled = data?.maxEnabled ?? 12
  const memoryPaused = data?.memoryPaused === true
  const suggestedRules = rules.filter((rule) => rule.status === 'suggested')
  const activeRules = rules.filter((rule) => rule.status === 'enabled')
  const handleDecision = (rule: AutopilotRule, decision: AutopilotRuleDecision) =>
    answer.mutate({ rule, decision })

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line-control/70 bg-surface-raised p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-primary">{t('Operational rules')}</p>
        <Button
          size="xs"
          variant="secondary"
          disabled={suggest.isPending || memoryPaused}
          onClick={() => suggest.mutate()}
        >
          <BookOpen aria-hidden className="size-3.5" />
          {suggest.isPending ? t('Learning…') : t('Learn from my tasks')}
        </Button>
      </div>
      <p className="text-secondary">
        {t(
          'Rules guide how Berga flags stalled tasks and drafts assisted replies. They never weaken privacy or automatic reply safeguards.',
        )}
      </p>
      <p className="text-secondary">
        {t(
          'With active rules, a check that suggests a reply asks the AI once more with the same task text, on the same AI account or plan.',
        )}
      </p>
      <RulesEmptyOrPaused
        memoryPaused={memoryPaused}
        isEmpty={suggestedRules.length === 0 && activeRules.length === 0}
      />
      <AutopilotRuleSection
        title={t('Suggested for review')}
        rules={suggestedRules}
        busy={answer.isPending}
        memoryPaused={memoryPaused}
        onDecision={handleDecision}
        onOpenSession={onOpenSession}
      />
      <AutopilotRuleSection
        title={t('Active rules')}
        countText={t('{count} of {max} active', {
          count: String(activeRules.length),
          max: String(maxEnabled),
        })}
        rules={activeRules}
        busy={answer.isPending}
        memoryPaused={memoryPaused}
        onDecision={handleDecision}
        onOpenSession={onOpenSession}
      />
    </div>
  )
}
