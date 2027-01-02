import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'

import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import { fieldClass } from '../../../components/ui/input-group'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { outcomePeriod } from '../../../../shared/mexerica/page-outcomes'

import { ModalBody, ModalFooter } from '../../dialog/ModalLayout'
import { formatDate, percentage } from './time'

import type {
  Counts,
  OutcomeDay,
  OutcomeMeasurements,
  OutcomeResult,
  PageOutcome,
  ReviewInput,
} from '../../../../shared/mexerica/page-outcomes'

type Fields = Record<string, { before: string; after: string }>
const empty = { before: '', after: '' }
const numeric = (value: string) => (value === '' ? null : Number(value))
const valid = (value: string) =>
  value === '' || (/^\d{1,10}$/u.test(value) && Number(value) <= 1_000_000_000)
const numbers = ({ before, after }: typeof empty): Counts => ({
  before: numeric(before),
  after: numeric(after),
})

export function ReviewOutcome({
  row,
  day,
  busy,
  close,
  save,
}: {
  row: PageOutcome
  day: OutcomeDay
  busy: boolean
  close: () => void
  save: (input: ReviewInput) => Promise<boolean>
}) {
  const [values, setValues] = useState<Fields>({})
  const [fullWindows, setFullWindows] = useState(false)
  const [decision, setDecision] = useState('')
  const saved = row.reviews?.[day]
  const from = outcomePeriod(row.target.updated, day)
  const ok = Object.values(values).every(({ before, after }) => valid(before) && valid(after))
  const measures = {
    day,
    fullWindows,
    target: numbers(values[row.target.id] ?? empty),
    controls: row.controls.map(({ id }) => ({ id, ...numbers(values[id] ?? empty) })),
  }
  const preview = useMutation(
    {
      mutationFn: (input: OutcomeMeasurements) =>
        window.api.mexericaPages({ kind: 'previewOutcome', id: row.id, input }),
      onError: (error) =>
        toast.apiError(t('Could not load your pages.'), error, {
          fallback: t('Check your connection and try again.'),
        }),
    },
    queryClient,
  )
  const locked = busy || preview.isPending

  async function saveReviewed() {
    if (!preview.data) return
    if (await save({ ...measures, decision, previewId: preview.data.previewId })) preview.reset()
  }

  return (
    <Modal
      open
      title={t('Check after {days} days', { days: day })}
      description={row.target.title}
      width={650}
      onClose={locked ? undefined : close}
      footer={
        <ModalFooter>
          <Button
            variant={saved ? 'secondary' : 'ghost'}
            size="sm"
            disabled={locked}
            onClick={close}
          >
            {saved ? t('Close') : t('Cancel')}
          </Button>
          {!saved &&
            (preview.data ? (
              <Button
                size="sm"
                disabled={locked || !decision.trim()}
                onClick={() => void saveReviewed()}
              >
                {t('Save')}
              </Button>
            ) : (
              <Button size="sm" disabled={locked || !ok} onClick={() => preview.mutate(measures)}>
                {t('Review')}
              </Button>
            ))}
        </ModalFooter>
      }
    >
      <ModalBody className="flex flex-col gap-3 text-[13px]">
        <p className="text-secondary">
          {t('Version')} {row.target.version} · {formatDate(from.published)}
        </p>
        <div className="space-y-1">
          <p className="font-medium text-primary">{row.goal}</p>
          <p className="text-secondary">
            {t('Metric')} · {row.measure} · {row.direction === 'higher' ? t('More') : t('Less')}
          </p>
        </div>
        <div className="space-y-1 text-secondary">
          <p>
            {t('Before')} · {formatDate(from.start)} → {formatDate(from.published)}
          </p>
          <p>
            {t('After')} · {formatDate(from.published)} → {formatDate(from.end)}
          </p>
        </div>
        <h4 className="text-[13px] font-medium">{t('Manual measurements')}</h4>
        {!saved && (
          <p className="text-secondary">
            {t(
              'Use complete periods and the same measure for every page. Leave missing counts blank.',
            )}
          </p>
        )}
        {[row.target, ...row.controls].map(({ id, title }) => {
          const stored =
            id === row.target.id ? saved?.target : saved?.controls.find((entry) => entry.id === id)

          return saved ? (
            <div key={id} className="text-secondary">
              <span className="font-medium text-primary">{title}</span>
              {' · '}
              {t('Before')} {stored?.before ?? t('No data')} · {t('After')}{' '}
              {stored?.after ?? t('No data')}
              {saved.result.excluded.includes(id) && (
                <span>
                  {' · '}
                  {t('Excluded because the page changed.')}
                </span>
              )}
            </div>
          ) : (
            <Measurement
              key={id}
              title={title}
              excluded={preview.data?.excluded.includes(id) === true}
              counts={values[id] ?? empty}
              disabled={locked}
              edit={(part, value) => {
                setValues((previous) => ({
                  ...previous,
                  [id]: { ...(previous[id] ?? empty), [part]: value },
                }))
                preview.reset()
              }}
            />
          )
        })}
        {!saved && (
          <label className="flex items-center gap-2">
            <Checkbox
              checked={fullWindows}
              onCheckedChange={(checked) => {
                setFullWindows(checked)
                preview.reset()
              }}
              disabled={locked}
            />
            {t('Both periods are complete and comparable')}
          </label>
        )}
        {!saved && !ok && (
          <p className="text-secondary">{t('Enter whole numbers from 0 to 1,000,000,000.')}</p>
        )}
        {(saved || preview.data) && <Result result={saved?.result ?? preview.data!} />}
        {saved ? (
          <div>
            <p className="font-medium text-primary">
              {t('Decision')} · {formatDate(Date.parse(saved.recordedAt))}
            </p>
            <p className="whitespace-pre-wrap text-secondary">{saved.decision}</p>
          </div>
        ) : (
          preview.data && (
            <label className="grid gap-1">
              {t('Decision')}
              <textarea
                className={`${fieldClass} min-h-16 py-1.5`}
                maxLength={500}
                value={decision}
                onChange={(event) => setDecision(event.target.value)}
              />
            </label>
          )
        )}
      </ModalBody>
    </Modal>
  )
}

function Measurement({
  title,
  counts,
  disabled,
  excluded,
  edit,
}: {
  title: string
  counts: typeof empty
  disabled: boolean
  excluded: boolean
  edit: (part: keyof typeof empty, value: string) => void
}) {
  const id = useId()

  return (
    <fieldset className="grid grid-cols-2 gap-x-2 gap-y-1">
      <legend className="mb-1 font-medium">{title}</legend>
      {excluded && (
        <p className="col-span-2 text-secondary">{t('Excluded because the page changed.')}</p>
      )}
      {(['before', 'after'] as const).map((part) => (
        <label key={part} htmlFor={`${id}-${part}`} className="grid gap-1 text-secondary">
          {part === 'before' ? t('Before') : t('After')}
          <input
            id={`${id}-${part}`}
            className={`${fieldClass} h-8`}
            inputMode="numeric"
            value={counts[part]}
            maxLength={10}
            onChange={(event) => edit(part, event.target.value)}
            disabled={disabled}
          />
        </label>
      ))}
    </fieldset>
  )
}

function Result({ result }: { result: OutcomeResult }) {
  const message = {
    improved: t('Indication of improvement'),
    no_improvement: t('No indication of improvement'),
    insufficient: t('Insufficient comparable data'),
    page_changed: t('The published version changed.'),
  }[result.state]

  return (
    <div className="space-y-1" role="status">
      <p className="font-medium text-primary">{message}</p>
      {result.targetChange !== undefined && result.controlChange !== undefined && (
        <p className="text-secondary">
          {t('Page change: {target} · Similar pages: {controls}', {
            target: percentage(result.targetChange),
            controls: percentage(result.controlChange),
          })}
        </p>
      )}
      <p className="text-secondary">{t('This comparison does not establish cause.')}</p>
    </div>
  )
}
