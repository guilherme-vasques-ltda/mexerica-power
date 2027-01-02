import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { openProjectPage } from '../../projects/project-page'
import { request } from '../client'
import { useCouncilWrite } from '../council/queries'
import { bergaKeys } from '../queries'

import { ChoiceView } from './ChoiceView'
import { LessonForm, Preview, PublishForm, RecordForm, WatchForm } from './DecisionActions'
import { formatTime } from './time'

import type { CouncilRequest, CouncilScope } from '../../../../shared/mexerica/council'
import type { Change, Journal } from '../../../../shared/mexerica/council-decision'

type Props = { scope: CouncilScope; council: CouncilRequest }

export function CouncilDecision({ scope, council }: Props) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant={council.reviewDue ? 'secondary' : 'ghost'}
        size="sm"
        onClick={() => setOpen(true)}
      >
        {council.reviewDue ? t('Review decision') : t('Decision')} · {t('Only you')}
      </Button>
      {open && (
        <JournalDialog
          key={JSON.stringify([scope.teamId, scope.userId, council.id, council.version])}
          scope={scope}
          council={council}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}

type Mode = 'record' | 'watch' | 'learn' | 'publish'

function JournalDialog({ scope, council, close }: Props & { close: () => void }) {
  const { teamId, userId } = scope
  const queryKey = [
    ...bergaKeys.all(teamId, userId),
    'council',
    'journal',
    council.id,
    council.version,
  ]
  const query = useQuery(
    {
      queryKey,
      retry: false,
      staleTime: 0,
      gcTime: 0,
      queryFn: () =>
        request(teamId, {
          kind: 'council',
          userId,
          command: { action: 'journal', id: council.id },
        }) as Promise<Journal>,
    },
    queryClient,
  )
  const data = query.data
  const write = useCouncilWrite<Journal>(scope)
  const [review, setReview] = useState<Change>()
  const [form, setForm] = useState<{ mode: Mode; snapshot: Journal }>()
  const managed = data?.publication?.managedByProject ? data.publication.projectId : undefined
  const current = data?.history[0]?.version === council.version ? data.history[0] : undefined
  const stale = form && form.snapshot.sequence !== data?.sequence
  const invalid = Boolean(query.isError || (data && data.version !== council.version) || stale)
  const save = () => {
    if (!review || !form || invalid || write.isPending) return
    write.mutate(
      {
        action: 'changeJournal',
        id: council.id,
        version: council.version,
        sequence: form.snapshot.sequence,
        change: review,
      },
      {
        onSuccess: (next) => {
          queryClient.setQueryData(queryKey, next)
          setReview(undefined)
          setForm(undefined)
        },
      },
    )
  }
  const back = () => {
    if (review && review.action !== 'clear' && review.action !== 'dismiss' && !invalid)
      setReview(undefined)
    else {
      setReview(undefined)
      setForm(undefined)
    }
  }

  return (
    <Modal
      open
      title={t('Decision')}
      onClose={write.isPending ? undefined : close}
      footer={
        <ModalFooter>
          <Button disabled={write.isPending} variant="secondary" onClick={form ? back : close}>
            {form ? t('Back') : t('Close')}
          </Button>
          {review && !invalid && (
            <Button disabled={write.isPending} onClick={save}>
              {review.action === 'publish' ? t('Publish') : t('Confirm')}
            </Button>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3 text-[13px] wrap-anywhere">
        <p className="font-semibold" dir="auto">
          {council.question}
        </p>
        {invalid ? (
          <p role="alert">{t('Close and reopen to review the latest decision.')}</p>
        ) : !data ? (
          <p>{t('Loading…')}</p>
        ) : !form ? (
          <>
            <p>
              {t('Berga Council')} · {council.result?.recommendation || '—'}
            </p>
            {current && <ChoiceView choice={current} />}
            {data.watch && <WatchSummary data={data} />}
            {data.lesson && (
              <p>
                {t('Lessons')} · {data.lesson.words} → {data.lesson.meaning} ·{' '}
                {data.lesson.evidence}
              </p>
            )}
            {data.publication && (
              <p>
                {t('Project')} · {data.publication.text}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setForm({ mode: 'record', snapshot: data })}>
                {current ? t('Edit') : t('Add decision')}
              </Button>
              {current && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setForm({ mode: 'watch', snapshot: data })}
                  >
                    {t('Add a reminder')}
                  </Button>
                  {data.watch && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setForm({ mode: 'watch', snapshot: data })
                        setReview({ action: 'dismiss' })
                      }}
                    >
                      {t('Dismiss')}
                    </Button>
                  )}
                  {data.memoryAllowed ? (
                    <>
                      {managed ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            close()
                            openProjectPage(teamId, managed)
                          }}
                        >
                          {t('Open project')}
                        </Button>
                      ) : (
                        data.publication !== null && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setForm({ mode: 'publish', snapshot: data })}
                          >
                            {t('Share')} · {t('Project')}
                          </Button>
                        )
                      )}
                      {current.expected && !data.lesson && !data.minutes && (
                        <p>
                          {t('Lessons')} · {t('Paused')}
                        </p>
                      )}
                      {current.expected && !data.lesson && data.minutes && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setForm({ mode: 'learn', snapshot: data })}
                        >
                          {t('Check the result')}
                        </Button>
                      )}
                    </>
                  ) : (
                    <p>{t('Memory is off.')}</p>
                  )}
                </>
              )}
              {!!data.history.length && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setForm({ mode: 'record', snapshot: data })
                    setReview({ action: 'clear', confirmed: true })
                  }}
                >
                  {t('Clear history')}
                </Button>
              )}
            </div>
            {data.history.slice(current ? 1 : 0).map((entry) => (
              <details key={entry.recordedAt}>
                <summary>
                  {t('Previous')} · {formatTime(entry.recordedAt)}
                </summary>
                <p>
                  {t('Berga Council')} · {entry.recommendation || '—'}
                </p>
                <ChoiceView choice={entry} />
              </details>
            ))}
          </>
        ) : (
          <>
            <div hidden={Boolean(review)} className="space-y-3">
              {form.mode === 'record' && <RecordForm data={form.snapshot} review={setReview} />}
              {form.mode === 'watch' && <WatchForm data={form.snapshot} review={setReview} />}
              {form.mode === 'publish' && <PublishForm data={form.snapshot} review={setReview} />}
              {form.mode === 'learn' && <LessonForm data={form.snapshot} review={setReview} />}
            </div>
            {review && (
              <>
                <p>
                  {t('Account')} · <bdi>{userId.slice(-8)}</bdi> · {t('Time zone')} ·{' '}
                  {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </p>
                <Preview change={review} data={form.snapshot} />
              </>
            )}
          </>
        )}
      </ModalBody>
    </Modal>
  )
}

function WatchSummary({ data }: { data: Journal }) {
  const watch = data.watch!
  const condition = watch.condition
  const label = {
    paused: t('Paused'),
    unavailable: t('Could not check'),
    ready: t('Review decision'),
    waiting: t('Waiting'),
    expired: t('Expired'),
  }[watch.state]

  return (
    <p role="status">
      {t('Reminder')} · {label} ·{' '}
      {condition?.kind === 'task'
        ? t('When the job finishes') +
          ' · ' +
          (data.tasks.find((task) => task.id === condition.sessionId)?.title ??
            condition.sessionId.slice(-6))
        : condition
          ? formatTime(condition.at)
          : null}{' '}
      · {t('Until')} {formatTime(watch.until)}
    </p>
  )
}
