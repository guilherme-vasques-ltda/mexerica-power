import clsx from 'clsx'
import { ChevronRight, Database } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { size } from '../files/labels'
import { opensRow } from '../table/rowClick'

import { RecordDetails } from './RecordDetails'
import { summarize } from './records'
import { Cleanup } from './StorageActions'

import type { SavedRecord, Usage } from './records'
import type { CleanupPlan } from './StorageActions'

type Props = {
  databases: Usage[]
  records: (item: Usage) => SavedRecord[]
  preview: (item: Usage) => Promise<CleanupPlan>
}
const amount = (n: number | null) => (n === null ? t('Unavailable') : size(n))
const timestamp = (n: number | null) =>
  n === null ? '—' : new Date(n).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })

/** What the person's Bots keep on this computer, by size or by how long it sits unused. */
export function StorageView({ databases, records, preview }: Props) {
  const [bot, setBot] = useState('')
  const [order, setOrder] = useState('size')
  const [activeId, setActiveId] = useState<string>()
  const active = databases.find((item) => item.id === activeId)
  const { total } = summarize(databases)
  const { rows } = summarize(databases.filter((item) => !bot || item.bot === bot))
  const weight = (item: Usage) =>
    item.main === null || item.auxiliary === null ? -1 : item.main + item.auxiliary

  rows.sort((a, b) =>
    order === 'size' ? weight(b) - weight(a) : (a.updated ?? Infinity) - (b.updated ?? Infinity),
  )
  const options = [...new Set(databases.map((row) => row.bot))].map((value) => ({
    value,
    label: value,
  }))

  return (
    <div className="space-y-3 text-[13px] text-main">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2">
          <Database className="size-4 text-secondary" />
          <span className="font-semibold tabular-nums">{amount(total)}</span>
          <span className="text-secondary">
            {t('SQLite and auxiliary files only. Not the entire app.')}
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          {options.length > 1 && (
            <AppSelect
              size="sm"
              ariaLabel={t('Bot')}
              value={bot}
              onValueChange={setBot}
              options={[{ value: '', label: t('All Bots') }, ...options]}
            />
          )}
          <AppSelect
            size="sm"
            ariaLabel={t('Sort')}
            value={order}
            onValueChange={setOrder}
            options={[
              { value: 'size', label: t('Largest first') },
              { value: 'activity', label: t('Least recently updated') },
            ]}
          />
        </div>
      </div>
      <div className="overflow-auto rounded-xl border border-line-control">
        <table className="w-full whitespace-nowrap text-left">
          <thead className="bg-surface text-xs text-secondary">
            <tr>
              {[
                t('Dataset'),
                t('Bot'),
                'SQLite',
                t('Auxiliary files'),
                t('Reusable'),
                t('Updated'),
                t('Details'),
              ].map((title) => (
                <th scope="col" className="px-3 py-3 font-medium" key={title}>
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                onClick={(e) => {
                  if (
                    row.main !== null &&
                    opensRow(e.target, e.currentTarget, window.getSelection()?.toString())
                  )
                    setActiveId(row.id)
                }}
                className={clsx(
                  'border-t border-line-control hover:bg-state-hover',
                  row.main !== null && 'cursor-pointer',
                )}
              >
                <th scope="row" className="px-3 py-3 font-semibold">
                  {row.name}
                </th>
                {[
                  row.bot,
                  amount(row.main),
                  amount(row.auxiliary),
                  amount(row.reusable),
                  timestamp(row.updated),
                ].map((value, i) => (
                  <td className="px-3 tabular-nums" key={i}>
                    {value}
                  </td>
                ))}
                <td className="px-3">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={row.main === null}
                    onClick={() => setActiveId(row.id)}
                  >
                    {t('View')}
                    <ChevronRight className="size-4" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {active && (
        <Modal
          open
          width={1100}
          title={`${active.name} · ${active.bot}`}
          onClose={() => setActiveId(undefined)}
          footer={
            <Cleanup
              key={active.id}
              preview={() => preview(active)}
              close={() => setActiveId(undefined)}
            />
          }
        >
          <div className="px-5 py-2">
            <RecordDetails rows={records(active)} />
          </div>
        </Modal>
      )}
    </div>
  )
}
