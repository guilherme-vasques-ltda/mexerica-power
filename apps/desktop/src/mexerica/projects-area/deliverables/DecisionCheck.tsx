import { useMutation, useQuery } from '@tanstack/react-query'
import { ListChecks } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { deadlineLabel } from './deadlineLabel'
import { deadlineAlertsQuery, decisionCheckQuery, saveDecisionCheck } from './decisionQueries'
import { openDeliverablesPage } from './navigation'
import { deliverablesListQuery } from './queries'

import type { DecisionRevision } from '../../../../shared/mexerica/project-decisions'
import type { DecisionScope } from '../../projects/decision-queries'
import type { DecisionCheck as Check, DecisionEvidence } from './decisionContract'

type Props = { scope: DecisionScope; decisionId: string; revision: DecisionRevision }
const wording = (status: Check['status']) => {
  if (status === 'off') return t('Disabled')
  if (status === 'changed') return t('The decision changed. Choose the deliverables again.')
  if (status === 'verified') return t('Verified')
  if (status === 'divergent') return t('Different deadline')

  return t('Not verified')
}

function Evidence({
  result,
  timeZone,
  open,
}: {
  result: DecisionEvidence | null
  timeZone?: string
  open: (id: string) => void
}) {
  if (!result) return <li>{t('Not verified')}</li>

  return (
    <li className="space-y-1 break-words">
      <Button size="sm" variant="ghost" className="max-w-full" onClick={() => open(result.id)}>
        <span className="truncate">{result.title}</span>
      </Button>
      <p className="text-secondary">
        {t('Version {version}', { version: String(result.revision) })} · {wording(result.status)}
      </p>
      {result.value && (
        <p className="tabular-nums">
          <bdi>{deadlineLabel(result.value, timeZone)}</bdi> ·{' '}
          {t('Line {line}', { line: String(result.line) })}
        </p>
      )}
    </li>
  )
}

function Selection({
  teamId,
  userId,
  projectId,
  check,
  noteId,
  instant,
  close,
}: DecisionScope & { check: Check; noteId: string; instant: string; close: () => void }) {
  const query = deliverablesListQuery(teamId, userId, projectId)
  const deliveries = useQuery({ ...query, refetchOnMount: 'always' }, queryClient)
  const [a, chooseA] = useState<DecisionEvidence | null>(null)
  const [b, chooseB] = useState<DecisionEvidence | null>(null)
  const options = (deliveries.isError ? [] : (deliveries.data ?? [])).filter((doc) => !doc.link)
  const first = options.find((doc) => doc.id === a?.id && doc.revision === a.revision)
  const second = options.find((doc) => doc.id === b?.id && doc.revision === b.revision)
  const save = useMutation(
    {
      mutationFn: (disable: boolean) =>
        saveDecisionCheck(teamId, {
          projectId,
          noteId,
          decisionVersion: check.version,
          expectedId: check.checkId,
          deliverables:
            !disable && first && second
              ? [
                  { id: first.id, revision: first.revision },
                  { id: second.id, revision: second.revision },
                ]
              : null,
        }),
      onSuccess: async () => {
        await queryClient.invalidateQueries({
          queryKey: decisionCheckQuery(teamId, userId, projectId, noteId).queryKey,
        })
        void queryClient.invalidateQueries({
          queryKey: deadlineAlertsQuery(teamId, userId).queryKey,
        })
        close()
      },
      onError: (error: unknown) =>
        toast.apiError(t('Could not save'), error, { fallback: t('Try again.') }),
    },
    queryClient,
  )

  return (
    <div className="space-y-3">
      <p>
        {t('Add this deadline as a separate paragraph in both deliverables.')}
        <code dir="ltr" className="block break-all text-secondary">
          Deadline: {instant}
        </code>
      </p>
      {deliveries.isError ? (
        <Button size="sm" variant="secondary" onClick={() => void deliveries.refetch()}>
          {t('Try again')}
        </Button>
      ) : deliveries.isPending ? (
        <p role="status">{t('Loading…')}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {[
            { label: t('First deliverable'), value: a, other: b, change: chooseA },
            { label: t('Second deliverable'), value: b, other: a, change: chooseB },
          ].map(({ label, value, other, change }) => (
            <AppSelect
              key={label}
              ariaLabel={label}
              value={value?.id ?? ''}
              options={options
                .filter((doc) => doc.id !== other?.id)
                .map((doc) => ({
                  value: doc.id,
                  label: doc.title,
                  description: t('Version {version}', { version: String(doc.revision) }),
                }))}
              placeholder={label}
              onValueChange={(id) => {
                const doc = options.find((item) => item.id === id)

                change(doc ? { ...doc, status: 'unverified' } : null)
              }}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={close} disabled={save.isPending}>
          {t('Cancel')}
        </Button>
        {check.checkId && (
          <Button
            size="sm"
            variant="secondary"
            disabled={save.isPending}
            onClick={() => save.mutate(true)}
          >
            {t('Turn off')}
          </Button>
        )}
        <Button
          size="sm"
          disabled={save.isPending || deliveries.isFetching || !first || !second || a?.id === b?.id}
          onClick={() => save.mutate(false)}
        >
          {t('Check now')}
        </Button>
      </div>
    </div>
  )
}

function CheckDialog({ scope, decisionId, revision, onClose }: Props & { onClose: () => void }) {
  const { teamId, userId, projectId } = scope
  const query = useQuery(decisionCheckQuery(teamId, userId, projectId, decisionId), queryClient)
  const [editing, edit] = useState<Check>()
  const check = query.isFetchedAfterMount && !query.isError ? query.data : undefined
  const field = revision.decision?.conditions.find((item) => item.kind === 'deadline')
  const instant = field?.value.kind === 'instant' ? field.value.instant : undefined
  const result = check && 'items' in check ? check : null

  return (
    <Modal title={t('Check deliverables')} open onClose={onClose}>
      <div className="space-y-4 px-5 pb-5 text-[13px]">
        {check?.version === revision.version && (
          <p className="whitespace-pre-wrap break-words">{revision.text}</p>
        )}
        {query.isError ? (
          <div className="space-y-2">
            <p role="status">{t('Could not check')}</p>
            <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : check && check.version !== revision.version ? (
          <p role="status">{t('This decision was replaced.')}</p>
        ) : !check ? (
          <p role="status">{t('Checking…')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <strong role="status">{wording(check.status)}</strong>
              {result && (
                <time className="text-secondary" dateTime={result.checkedAt}>
                  {new Date(result.checkedAt).toLocaleString(locale)}
                </time>
              )}
            </div>
            {result && (
              <>
                <p>
                  {t('Deadline')} ·{' '}
                  <bdi className="tabular-nums">
                    {deadlineLabel(result.expected, result.expectedTimeZone)}
                  </bdi>
                </p>
                <ul className="space-y-3">
                  {result.items.map((item, i) => (
                    <Evidence
                      key={item?.id ?? i}
                      result={item}
                      timeZone={result.expectedTimeZone}
                      open={(id) => {
                        onClose()
                        openDeliverablesPage(teamId, projectId, id)
                      }}
                    />
                  ))}
                </ul>
              </>
            )}
            {check.canManage && editing && instant ? (
              <Selection
                teamId={teamId}
                userId={userId}
                projectId={projectId}
                instant={instant}
                noteId={decisionId}
                check={editing}
                close={() => edit(undefined)}
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                {check.canManage && instant && (
                  <Button size="sm" variant="secondary" onClick={() => edit(check)}>
                    {t('Choose deliverables')}
                  </Button>
                )}
                {check.checkId && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={query.isFetching}
                    onClick={() => void query.refetch()}
                  >
                    {t('Check again')}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

export function DecisionCheck(props: Props) {
  const [open, setOpen] = useState(false)
  const label = t('Check deliverables')

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <ListChecks aria-hidden className="size-3.5 text-link" />
        {label}
      </Button>
      {open && <CheckDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}
