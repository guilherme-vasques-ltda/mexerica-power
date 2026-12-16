import { Bot, LockKeyhole, Search } from 'lucide-react'
import { useState } from 'react'

import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'

import { filterRecords } from './records'

import type { SavedRecord } from './records'

function options(rows: SavedRecord[], key: 'bot' | 'dataset', all: string) {
  return [
    { value: '', label: all },
    ...Array.from(new Set(rows.map((row) => row[key])), (value) => ({ value, label: value })),
  ]
}

const stamp = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
})

export function RecordDetails({ rows, openId }: { rows: SavedRecord[]; openId?: string }) {
  const [query, search] = useState('')
  const [bot, selectBot] = useState('')
  const [dataset, selectDataset] = useState('')
  const [id, select] = useState(openId)
  const visible = filterRecords(rows, query, bot, dataset)
  const current = visible.find((row) => row.id === id) ?? visible[0]

  return (
    <section className="@container flex h-full flex-col bg-main text-sm text-primary">
      <div className="min-h-0 flex-1 overflow-auto py-2">
        <h2 className="text-xl font-semibold">{t('What your Bots saved')}</h2>
        <p className="mt-1 text-secondary">
          {t('Select a record to see where it came from and why it was saved.')}
        </p>
        <div className="my-5 flex flex-wrap gap-2">
          <InputGroup className="flex h-9 min-w-48 flex-1 items-center gap-2 rounded-md border border-line-control bg-surface px-3">
            <Search className="size-4 shrink-0 text-secondary" />
            <InputGroupInput
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              className="min-w-0 flex-1"
              aria-label={t('Search records or sources')}
              placeholder={t('Search records or sources')}
            />
          </InputGroup>
          {new Set(rows.map((row) => row.dataset)).size > 1 && (
            <AppSelect
              className="min-w-40"
              ariaLabel={t('Dataset')}
              value={dataset}
              options={options(rows, 'dataset', t('All datasets'))}
              onValueChange={selectDataset}
            />
          )}
          {new Set(rows.map((row) => row.bot)).size > 1 && (
            <AppSelect
              className="min-w-36"
              ariaLabel={t('Bot')}
              value={bot}
              options={options(rows, 'bot', t('All Bots'))}
              onValueChange={selectBot}
            />
          )}
        </div>
        <div className="grid items-start gap-5 @[900px]:grid-cols-[minmax(0,1fr)_260px]">
          <div className="overflow-auto rounded-xl border border-line-control">
            <table className="w-full whitespace-nowrap text-left">
              <thead className="sticky top-0 bg-surface text-xs text-secondary">
                <tr>
                  {[t('Record'), t('Value'), t('Bot'), t('Updated')].map((label) => (
                    <th scope="col" key={label} className="px-4 py-3 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.id}
                    className={`border-t border-line-control ${row === current ? 'bg-state-selected' : 'hover:bg-state-hover'}`}
                  >
                    <th scope="row" className="font-normal">
                      <button
                        type="button"
                        className="block w-full px-4 py-3 text-left"
                        aria-pressed={row === current}
                        onClick={() => select(row.id)}
                      >
                        <span className="block font-semibold">{row.label}</span>
                        <span className="block text-xs text-secondary">{row.dataset}</span>
                      </button>
                    </th>
                    <td className="px-4 tabular-nums">
                      {row.value.toLocaleString(locale)} {row.unit}
                    </td>
                    <td className="px-4">
                      <span className="flex items-center gap-2">
                        <Bot className="size-4 text-secondary" />
                        {row.bot}
                      </span>
                    </td>
                    <td className="px-4 text-secondary">{stamp.format(row.updated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p
              role="status"
              className="border-t border-line-control px-4 py-3 text-xs text-secondary"
            >
              {visible.length
                ? t('Records: {count}', { count: visible.length })
                : rows.length
                  ? t('No matching records')
                  : t('No saved records yet')}
            </p>
          </div>
          {current && (
            <aside
              className="rounded-xl border border-line-control bg-surface p-5 [overflow-wrap:anywhere]"
              aria-live="polite"
            >
              <p className="flex items-center gap-2 text-xs text-secondary">
                <LockKeyhole className="size-3.5" />
                {t('Private')}
              </p>
              <h3 className="mt-4 text-lg font-semibold">{current.label}</h3>
              <p className="mb-4 text-secondary">{current.dataset}</p>
              <dl className="space-y-4 border-t border-line-control pt-4">
                {[
                  [t('Value'), `${current.value.toLocaleString(locale)} ${current.unit}`],
                  [t('Source'), current.source],
                  [t('Saved by'), current.bot],
                  [
                    t('Record date'),
                    new Date(`${current.date}T00:00:00Z`).toLocaleDateString(locale, {
                      dateStyle: 'medium',
                      timeZone: 'UTC',
                    }),
                  ],
                  [
                    t('Updated'),
                    new Date(current.updated).toLocaleString(locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  ],
                  [t('Purpose'), current.purpose],
                ].map(([name, value]) => (
                  <div key={name}>
                    <dt className="text-xs text-secondary">{name}</dt>
                    <dd className="mt-0.5">{value}</dd>
                  </div>
                ))}
              </dl>
            </aside>
          )}
        </div>
      </div>
    </section>
  )
}
