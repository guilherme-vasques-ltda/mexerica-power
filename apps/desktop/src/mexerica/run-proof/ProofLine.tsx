// Under a Bot's reply: one line with what its turn really did, and the names on demand (MEP-474).
import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronRight, CircleAlert, ReceiptText } from 'lucide-react'

import { disclosureControlClass } from '../../components/agent/panel/partChrome'
import { t } from '../../i18n'
import { useActivityDetailLevel } from '../activity-detail/preference'
import { useReplyTurns } from '../chat/checkpoints/useReplyTurns'

import { itemLabel, rowLabel } from './labels'
import { PROBLEMS, proofOf, proofRows } from './proof'

import type { ProofRow } from './proof'
import type { Message, Tab } from '../../components/agent/panel/model'

function Row({ row, summary = false }: { row: ProofRow; summary?: boolean }) {
  const names = [...new Set(row.items.map(itemLabel))]
  const more = names.length > 0 ? row.count - row.items.length : 0

  return (
    <li className="min-w-0">
      {!summary && (
        <span className={clsx(PROBLEMS.has(row.key) ? 'text-main' : 'text-secondary')}>
          {rowLabel(row)}
        </span>
      )}
      {names.length > 0 && (
        <span className="block text-tertiary [overflow-wrap:anywhere]">
          {names.map((name, index) => (
            <span key={name}>
              {index > 0 && ' · '}
              <bdi>{name}</bdi>
            </span>
          ))}
          {more > 0 && ` · ${t('+{count} more', { count: more })}`}
        </span>
      )}
      {row.key === 'unconfirmed' && (
        <span className="block text-tertiary">
          {t('It started, but no result came back. Check before asking for it again.')}
        </span>
      )}
    </li>
  )
}

export function ProofDetails({
  rows,
  summarized = [],
}: {
  rows: readonly ProofRow[]
  summarized?: readonly ProofRow[]
}) {
  const summaries = new Set(summarized.map((row) => row.key))

  return (
    <>
      <ul className="space-y-1.5">
        {rows
          .filter(
            (row) => !summaries.has(row.key) || row.items.length > 0 || row.key === 'unconfirmed',
          )
          .map((row) => (
            <Row key={row.key} row={row} summary={summaries.has(row.key)} />
          ))}
      </ul>
      <p className="mt-2 text-tertiary">
        {t('This comes from the results the app received, not from what the Bot wrote.')}
      </p>
    </>
  )
}

export function ProofLine({ tab, message }: { tab: Tab; message: Message }) {
  const level = useActivityDetailLevel()
  const proof = proofOf(message)
  // The card above already tells the files this reply changed, with the way to undo them.
  const filesShown = useReplyTurns(tab, message.id).length > 0

  if (!proof) return null
  const rows = proofRows(proof).filter(
    ({ key }) => (level !== 'zen' || PROBLEMS.has(key)) && !(filesShown && key === 'saved'),
  )

  if (rows.length === 0) return null
  const problem = PROBLEMS.has(rows[0]!.key)
  const Icon = problem ? CircleAlert : ReceiptText

  return (
    <Collapsible.Root className="mt-2 text-[12px]" data-proof-line="">
      <Collapsible.Trigger
        className={clsx(
          disclosureControlClass,
          'group flex max-w-full items-start gap-1.5 text-start text-tertiary transition-colors hover:text-secondary motion-reduce:transition-none',
        )}
      >
        <Icon
          aria-hidden
          className={clsx('mt-0.5 size-3.5 shrink-0', problem && 'text-status-warning')}
        />
        <span className="min-w-0">
          <span className="sr-only">{t('What the Bot did')}: </span>
          {rows.map((row, index) => (
            <span key={row.key}>
              {index > 0 && ' · '}
              <span className={clsx(PROBLEMS.has(row.key) && 'text-main')}>{rowLabel(row)}</span>
            </span>
          ))}
        </span>
        <ChevronRight
          aria-hidden
          className="mt-0.5 size-3.5 shrink-0 transition-transform group-data-[panel-open]:rotate-90 motion-reduce:transition-none rtl:-scale-x-100"
          strokeWidth={1.8}
        />
      </Collapsible.Trigger>
      <Collapsible.Panel className="t-acc-collapsible">
        <div className="ms-1.5 mt-1.5 border-s-2 border-line-control ps-3">
          <ProofDetails rows={rows} />
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  )
}
