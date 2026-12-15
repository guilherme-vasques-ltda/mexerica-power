import { ChevronRight, Cloud, Database, HardDrive, Layers, Paperclip } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { locale, t } from '../../i18n'
import { size } from '../files/labels'
import { StorageUsageBar } from '../files/StorageUsageBar'

import { RecordDetails } from './RecordDetails'
import { summarize } from './records'

import type { StorageQuota } from '../files/contract'
import type { SavedRecord, Usage } from './records'

type Props = {
  device: string
  openId?: string
  databases: Usage[] | null
  quota: StorageQuota | null
  files: { id: string; name: string; bytes: number; bot: string; attachment: boolean }[] | null
  openFile: (id: string) => void
  openDrive: () => void
  records: (item: Usage) => SavedRecord[]
  preview: (item: Usage) => { count: number; confirm: () => void }
}
const amount = (n: number | null) => (n === null ? t('Unavailable') : size(n))
const timestamp = (n: number | null) =>
  n === null ? '—' : new Date(n).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })

export function StorageView({
  device,
  openId,
  databases,
  quota,
  files,
  openDrive,
  openFile,
  records,
  preview,
}: Props) {
  const [bot, setBot] = useState('')
  const [order, setOrder] = useState('size')
  const [active, setActive] = useState<Usage>()
  const [attachments, setAttachments] = useState<boolean>()
  const [plan, setPlan] = useState<ReturnType<Props['preview']>>()
  const all = databases ?? []
  const { total } = summarize(all)
  const { rows } = summarize(all.filter((item) => !bot || item.bot === bot))
  const weight = (item: Usage) =>
    item.main === null || item.auxiliary === null ? -1 : item.main + item.auxiliary

  rows.sort((a, b) =>
    order === 'size' ? weight(b) - weight(a) : (a.updated ?? Infinity) - (b.updated ?? Infinity),
  )
  const options = [...new Set([...all, ...(files ?? [])].map((row) => row.bot))].map((value) => ({
    value,
    label: value,
  }))
  const selected = files?.filter(
    (file) => file.attachment === attachments && (!bot || bot === file.bot),
  )

  return (
    <section className="h-full overflow-auto bg-main text-sm text-primary">
      <header className="flex items-center gap-2 border-b border-line-control px-6 py-4">
        <span className="text-secondary">{t('Management')}</span>
        <ChevronRight className="size-4 text-secondary" />
        <h1 className="font-semibold">{t('Storage')}</h1>
      </header>
      <div className="mx-auto max-w-5xl space-y-6 px-6 py-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <HardDrive className="size-5" />
            {device}
          </h2>
          <AppSelect
            ariaLabel={t('Bot')}
            className="min-w-40"
            value={bot}
            onValueChange={setBot}
            options={[{ value: '', label: t('All Bots') }, ...options]}
          />
        </div>
        <div className="grid gap-4 rounded-xl border border-line-control bg-surface p-5 sm:grid-cols-2">
          <div>
            <div className="flex items-center gap-2 text-secondary">
              <Database className="size-4" />
              {t('Local databases')}
            </div>
            <p className="my-2 text-2xl font-semibold tabular-nums">
              {amount(databases === null ? null : total)}
            </p>
            <p className="text-xs text-secondary">
              {t('SQLite and auxiliary files only. Not the entire app.')}
            </p>
            {all.length > 0 && (
              <p className="mt-1 text-xs text-secondary">
                {t('Updated')} · {timestamp(Math.min(...all.map((row) => row.measured)))}
              </p>
            )}
          </div>
          <div className="space-y-2 sm:border-l sm:border-line-control sm:pl-5">
            <h3 className="flex items-center gap-2 text-secondary">
              <Cloud className="size-4" />
              {t('Drive')} · {t('Cloud')}
            </h3>
            {quota ? (
              <StorageUsageBar
                quota={quota}
                usage={
                  quota.limitBytes === null
                    ? { bytes: quota.bytes, folders: {}, trash: { files: 0, bytes: 0 } }
                    : undefined
                }
              />
            ) : (
              <p>{t('Total unavailable')}</p>
            )}
            <Button size="sm" variant="secondary" onClick={() => setAttachments(false)}>
              {t('View files')}
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">{t('Local databases')}</h3>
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
                  <tr className="border-t border-line-control hover:bg-state-hover" key={row.id}>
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
                        onClick={() => setActive(row)}
                      >
                        {t('View')}
                        <ChevronRight className="size-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p className="p-5 text-secondary">
                {databases === null ? t('Unavailable') : t('No saved records yet')}
              </p>
            )}
          </div>
          <p className="mt-2 text-xs text-secondary">
            {t('Reusable space stays in the database. Deleting records may not free disk space.')}
          </p>
        </div>
        <div className="divide-y divide-line-control rounded-xl border border-line-control px-4">
          <div className="flex items-center gap-3 py-3">
            <Paperclip className="size-4 text-secondary" />
            <div className="flex-1">
              {t('Attachments')}
              <p className="text-xs text-secondary">
                {t('May already be in Drive. Not counted again.')}
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setAttachments(true)}>
              {t('View files')}
              <ChevronRight className="size-4" />
            </Button>
          </div>
          <div className="flex items-center gap-3 py-4">
            <Layers className="size-4 text-secondary" />
            <span className="flex-1">{t('Cache')}</span>
            <span className="text-secondary">{t('Not measured')}</span>
          </div>
        </div>
      </div>
      {active && databases?.includes(active) && (
        <Modal
          open
          width={1100}
          title={`${active.name} · ${active.bot}`}
          onClose={() => {
            setPlan(undefined)
            setActive(undefined)
          }}
          footer={
            <div className="flex flex-wrap items-center justify-end gap-3 px-5 py-3">
              {plan ? (
                <>
                  <p className="mr-auto">
                    {t('Delete all {count} records? This cannot be undone.', { count: plan.count })}
                  </p>
                  <Button variant="secondary" onClick={() => setPlan(undefined)}>
                    {t('Cancel')}
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      plan.confirm()
                      setPlan(undefined)
                      setActive(undefined)
                    }}
                  >
                    {t('Delete')}
                  </Button>
                </>
              ) : (
                <Button variant="secondary" onClick={() => setPlan(preview(active))}>
                  {t('Preview cleanup')}
                </Button>
              )}
            </div>
          }
        >
          <div className="px-5 py-2">
            <RecordDetails rows={records(active)} openId={openId} />
          </div>
        </Modal>
      )}
      {attachments !== undefined && (
        <Modal
          open
          title={attachments ? t('Attachments') : t('Drive')}
          onClose={() => setAttachments(undefined)}
        >
          <div className="p-5">
            {selected?.map((file) => (
              <div className="flex items-center gap-3 py-2" key={file.id}>
                <span className="flex-1">
                  {file.name} · {file.bot}
                </span>
                {size(file.bytes)}
                <Button size="sm" variant="secondary" onClick={() => openFile(file.id)}>
                  {t('Open')}
                </Button>
              </div>
            ))}
            {!selected?.length && <p>{selected ? t('No matching records') : t('Unavailable')}</p>}
            <Button className="mt-4" variant="secondary" onClick={openDrive}>
              {t('Open Drive')}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  )
}
