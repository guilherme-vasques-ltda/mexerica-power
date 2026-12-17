import { useId, useState } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { bytes, excerptLimit, turnKey } from '../engine/consultations'

import { useChangeConsultation } from './useConsultations'

import type { Consultation, Consultations, Scope, Turn } from '../engine/consultations'

export type ConsultationRowsProps = Consultations & { scope: Scope; names: Map<string, string> }

const time = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' })
const status = {
  running: t('Running'),
  completed: t('Completed'),
  stopped: t('Stopped'),
  failed: t('Failed'),
}
const warning = t('Stopping does not undo usage already billed by the AI provider.')

function Details({ item, scope }: { item: Consultation; scope: Scope }) {
  const stop = useChangeConsultation(scope)

  return (
    <>
      <p className="font-medium text-main">{status[item.status]}</p>
      <p>
        {time.format(Date.parse(item.startedAt))}
        {item.finishedAt && ` – ${time.format(Date.parse(item.finishedAt))}`}
      </p>
      <p>
        {t('Units: {reserved} reserved · {confirmed} confirmed', {
          reserved: item.reserved,
          confirmed: item.confirmed,
        })}
      </p>
      {item.result && (
        <p dir="auto" className="select-text whitespace-pre-wrap text-main">
          {item.result}
        </p>
      )}
      {item.status === 'running' && (
        <>
          <p>{warning}</p>
          <Button
            variant="secondary"
            size="xs"
            disabled={stop.isPending}
            onClick={() =>
              stop.mutate({ kind: 'stop', sessionId: item.sessionId, turnId: item.turnId })
            }
          >
            {t('Stop')}
          </Button>
        </>
      )}
    </>
  )
}

function Excerpt({ turn, scope }: { turn: Turn; scope: Scope }) {
  const [draft, setDraft] = useState('')
  const hint = useId()
  const start = useChangeConsultation(scope)
  const excerpt = draft.trim()
  const count = bytes(excerpt)

  return (
    <>
      <label className="w-full">
        {t('Paste an excerpt')}
        <textarea
          autoComplete="off"
          spellCheck={false}
          aria-describedby={hint}
          aria-invalid={count > excerptLimit}
          className="mt-1 block w-full rounded-md border border-line-control bg-main p-2 text-main focus:border-line-focus"
          value={draft}
          disabled={start.isPending}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <div id={hint}>
        <p className={count > excerptLimit ? 'text-warning' : undefined}>
          {t('{n} bytes', { n: `${String(count)} / ${String(excerptLimit)}` })}
        </p>
        <p>
          {t('Only this excerpt will be sent to the AI provider.')} {warning}
        </p>
      </div>
      <Button
        size="xs"
        disabled={!count || count > excerptLimit || start.isPending}
        onClick={(event) => {
          if (!event.isTrusted) return
          start.mutate(
            { ...turn, kind: 'start', consent: true, excerpt },
            { onSettled: start.reset },
          )
          setDraft('')
        }}
      >
        {t('Send excerpt')}
      </Button>
    </>
  )
}

export function ConsultationRows({ items, eligible, scope, names }: ConsultationRowsProps) {
  return [...items, ...eligible].map((row: Consultation | Turn) => {
    const bot = names.get(row.sessionId) ?? t('Bot')

    return (
      <div
        key={turnKey(row)}
        className="mx-0.5 mb-2 flex flex-col items-start gap-1.5 rounded-xl border border-line-control/60 bg-surface-sunken px-3 py-2 text-xs [overflow-wrap:anywhere] text-secondary"
      >
        <p className="font-medium text-main">{t('Consultation · {bot}', { bot })}</p>
        {'status' in row ? (
          <Details item={row} scope={scope} />
        ) : (
          <Excerpt turn={row} scope={scope} />
        )}
      </div>
    )
  })
}
