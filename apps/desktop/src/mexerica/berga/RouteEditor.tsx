import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { formatUsd } from '../../views/settings/tokenUsagePresentation'

import { BergaError, saveRoute } from './client'
import { shortTime } from './labels'
import { bergaKeys, routeQuery } from './queries'
import { draftOf, policyOf, runtimeName } from './route-model'
import { RouteLimits } from './RouteLimits'

import type { RoutePolicy, RouteRuntime, RouteView } from './contract'
import type { RouteDraft, SetDraft } from './route-model'

/** `brief` leaves out what the warning beside it already says. */
function usageText(usage: RouteView['usage'], brief = false): string {
  const parts = [t('This month: {runs} runs', { runs: usage.runs })]
  const cost = usage.measuredCostUsd

  if (cost !== undefined) parts.push(t('{cost} measured', { cost: formatUsd(cost) }))
  if (usage.unmeasuredTurns > 0 && !brief)
    parts.push(t('{n} turns without a measured cost', { n: usage.unmeasuredTurns }))

  return parts.join(' · ')
}

function RuntimeChoice({
  runtime,
  index,
  onChange,
}: {
  runtime: RouteRuntime
  index: number
  onChange: (on: boolean) => void
}) {
  const state = runtime.ready ? t('Available') : (runtime.unavailable ?? t('Unavailable'))

  return (
    <label className="flex min-h-7 cursor-pointer items-center gap-2 rounded-md px-1 hover:bg-state-hover">
      <Checkbox checked={index >= 0} onCheckedChange={onChange} />
      <span className="min-w-0 flex-1">
        <span className="text-primary">{runtimeName(runtime)}</span>
        <span className="text-tertiary">
          {' · '}
          {[runtime.provider, state].filter(Boolean).join(' · ')}
        </span>
      </span>
      {index === 0 && <span className="text-[11px] text-secondary">{t('Preferred')}</span>}
      {runtime.current && index !== 0 && (
        <span className="text-[11px] text-tertiary">{t('Current')}</span>
      )}
    </label>
  )
}

function RuntimeChoices({
  runtimes,
  draft,
  setDraft,
}: {
  runtimes: RouteRuntime[]
  draft: RouteDraft
  setDraft: SetDraft
}) {
  function toggle(runtimeId: string, on: boolean) {
    const rest = draft.runtimeIds.filter((id) => id !== runtimeId)

    setDraft({ ...draft, runtimeIds: on ? [...rest, runtimeId] : rest })
  }

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-[12px] font-medium text-secondary">
        {t('Computers it may run on')}
      </legend>
      {!runtimes.length && <p className="text-tertiary">{t('No computer available')}</p>}
      {runtimes.map((runtime) => (
        <RuntimeChoice
          key={runtime.runtimeId}
          runtime={runtime}
          index={draft.runtimeIds.indexOf(runtime.runtimeId)}
          onChange={(on) => toggle(runtime.runtimeId, on)}
        />
      ))}
      <p className="text-tertiary">
        {t('None checked: only the Bot’s own computer. The first checked is preferred.')}
      </p>
    </fieldset>
  )
}

function Receipts({ receipts }: { receipts: RouteView['receipts'] }) {
  if (!receipts.length) return null

  return (
    <section aria-label={t('Recent choices')}>
      <h4 className="text-[12px] font-medium text-secondary">{t('Recent choices')}</h4>
      <ul className="mt-1 flex flex-col gap-1">
        {receipts.map((receipt, index) => {
          const choice = [receipt.runtime, receipt.model, receipt.effort].filter(Boolean)

          return (
            <li key={`${receipt.at}-${String(index)}`} className="text-[12px]">
              <span className="text-tertiary">{shortTime(receipt.at)}</span>{' '}
              <span className="text-primary">{receipt.reason}</span>
              {[receipt.runtime, receipt.model].some(Boolean) && (
                <span className="text-secondary">
                  {' · '}
                  {choice.join(' · ')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function useSaveRoute(
  view: RouteView,
  teamId: string,
  userId: string,
  setDraft: SetDraft,
  onSaved?: () => void,
  limitsOnly?: boolean,
) {
  const key = bergaKeys.route(teamId, userId, view.botId)

  return useMutation(
    {
      mutationFn: (policy: RoutePolicy | null) =>
        saveRoute(teamId, view.botId, view.revision, policy),
      onSuccess: (next) => {
        queryClient.setQueryData(key, next)
        setDraft(draftOf(next))
        toast.success(limitsOnly ? t('Limit saved') : t('Rule saved'))
        onSaved?.()
      },
      onError: (error) => {
        if (error instanceof BergaError && error.status === 409) {
          toast.error(t('This rule changed elsewhere'), t('The latest version is shown again.'))
          void queryClient.invalidateQueries({ queryKey: key })

          return
        }
        toast.apiError(t('Could not save the rule'), error)
      },
    },
    queryClient,
  )
}

function Editor({
  view,
  teamId,
  userId,
  onSaved,
  limitsOnly,
}: {
  view: RouteView
  teamId: string
  userId: string
  onSaved?: () => void
  /** Only the monthly limits; the rest of the rule is kept as it is. */
  limitsOnly?: boolean
}) {
  const [draft, setDraft] = useState(() => draftOf(view))
  const save = useSaveRoute(view, teamId, userId, setDraft, onSaved, limitsOnly)

  return (
    <form
      className="mt-3 flex flex-col gap-3 border-t border-line-control/70 pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate(policyOf(draft, view.policy))
      }}
    >
      {!limitsOnly && view.rule && <p className="text-primary">{view.rule}</p>}
      <p className="text-secondary">{usageText(view.usage, limitsOnly)}</p>
      {!limitsOnly && <RuntimeChoices runtimes={view.runtimes} draft={draft} setDraft={setDraft} />}
      <RouteLimits draft={draft} setDraft={setDraft} limitsOnly={limitsOnly} />
      {view.usage.unmeasuredTurns > 0 && (
        <p className="text-status-warning">
          {t(
            'Some of this Agent’s work does not report its cost, so a spend limit may hold its next steps. A run limit avoids this.',
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="xs" disabled={save.isPending}>
          {limitsOnly ? t('Save limit') : t('Save rule')}
        </Button>
        {view.policy && !limitsOnly && (
          <Button
            type="button"
            size="xs"
            variant="secondary"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            {t('Clear rule')}
          </Button>
        )}
      </div>
      {!limitsOnly && <Receipts receipts={view.receipts} />}
    </form>
  )
}

/** One of the person's own Bots: where BERGA may run it, with which model, and how much. */
export function RouteEditor({
  teamId,
  userId,
  botId,
  onSaved,
  limitsOnly,
}: {
  teamId: string
  userId: string
  botId: string
  onSaved?: () => void
  /** Only the monthly limits; the rest of the rule is kept as it is. */
  limitsOnly?: boolean
}) {
  const route = useQuery(routeQuery(teamId, userId, botId), queryClient)

  if (route.isPending)
    return (
      <p role="status" className="mt-3 text-secondary">
        {t('Loading…')}
      </p>
    )
  if (route.isError)
    return (
      <div className="mt-3 flex items-center gap-2 text-secondary">
        {t('Could not load this rule.')}
        <Button size="xs" variant="secondary" onClick={() => void route.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )

  return (
    <Editor
      key={`${route.data.botId}:${String(route.data.revision)}`}
      view={route.data}
      teamId={teamId}
      userId={userId}
      onSaved={onSaved}
      limitsOnly={limitsOnly}
    />
  )
}
