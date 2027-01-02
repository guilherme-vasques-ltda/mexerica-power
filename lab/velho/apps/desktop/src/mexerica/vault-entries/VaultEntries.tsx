import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { vaultItemsQuery } from '../../lib/query/vault'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'
import { VaultItemForm } from '../../views/settings/VaultItems'

import { CATEGORIES, CATEGORY_ICON, CATEGORY_OF, categoryLabel } from './categories'
import { EntryForm } from './EntryForm'
import { CategoryPicker, NewEntry } from './NewEntry'
import { VaultLine } from './VaultLine'

import type { VaultDevice, VaultItemSummary } from '../../types/vault'
import type { Category } from './categories'
import type { EditLine, Line } from './VaultLine'

const key = (userId: string) => ['user', userId, 'vault', 'entries'] as const

/** What the page edits above the list: a new entry, an opened one, or a named key typed again. */
type Editing = { category: Category } | EditLine

const lineOfItem = (item: VaultItemSummary): Line => ({
  id: `item:${item.name}`,
  title: item.name,
  category: 'key',
  item,
})

/**
 * Everything this device's Vault keeps, in one list grouped by the kind of information. On open,
 * and whenever a device leaves the vault, the entries a departed device held are sealed again
 * under new keys.
 */
export function VaultEntries({
  userId,
  thisDeviceId,
  devices,
}: {
  userId: string
  thisDeviceId: string
  devices: VaultDevice[]
}) {
  const queryClient = useQueryClient()
  const available = useQuery({
    queryKey: [...key(userId), 'available'],
    queryFn: () => window.api.vaultEntriesAvailable(),
  })
  const on = available.data === true
  const list = useQuery({
    queryKey: key(userId),
    queryFn: () => window.api.vaultEntriesList(),
    enabled: on,
  })
  const documents = useQuery({
    queryKey: [...key(userId), 'documents'],
    queryFn: () => window.api.vaultEntriesDocuments(),
    enabled: on,
  })
  const items = useQuery(vaultItemsQuery(userId))
  const refresh = () => queryClient.invalidateQueries({ queryKey: key(userId) })
  const devicesKey = devices.map((device) => device.id).join(',')

  useEffect(() => {
    if (!on) return
    window.api
      .vaultEntriesRotate()
      .then((done) => {
        if (done > 0) void refresh()
      })
      .catch(() => {})
    // Rotation runs on open and each time the devices change, which is when one leaves.
  }, [on, devicesKey])

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Category | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)

  const lines: Line[] = [
    ...(list.data ?? []).map((entry) => ({
      id: entry.id,
      title: entry.shown?.title ?? t('Not available on this device'),
      category: entry.shown && CATEGORY_OF[entry.shown.type],
      entry,
    })),
    ...(items.data ?? []).map(lineOfItem),
  ]
  const query = search.trim().toLocaleLowerCase()
  const count = (category: Category) => lines.filter((line) => line.category === category).length
  const present = CATEGORIES.filter((category) => count(category) > 0)
  // The last one of a kind was deleted: its filter goes with it.
  const only = filter && present.includes(filter) ? filter : null
  const shown = lines.filter(
    (line) =>
      (!only || line.category === only) &&
      (!query || (line.category && line.title.toLocaleLowerCase().includes(query))),
  )
  const failed = [available, list, items].filter((read) => read.isError)
  const loading = available.isPending || items.isPending || (on && list.isPending)

  const saved = (id: string) => {
    setEditing(null)
    setSelected(id)
    void refresh()
  }
  const savedItem = (name: string) => saved(`item:${name}`)

  const row = (line: Line) => (
    <VaultLine
      key={line.id}
      line={line}
      userId={userId}
      thisDeviceId={thisDeviceId}
      devices={devices}
      entries={on}
      open={selected === line.id}
      onToggle={() => setSelected(selected === line.id ? null : line.id)}
      onEdit={setEditing}
      onSaved={saved}
      onRemoved={() => {
        setSelected(null)
        void refresh()
      }}
    />
  )

  const group = (category: Category | null) => {
    const own = shown.filter((line) => line.category === category)
    const Icon = category && CATEGORY_ICON[category]

    if (!own.length) return null

    return (
      <section key={category ?? 'closed'}>
        <h2 className="mb-2 flex items-center gap-2 text-[14px] font-medium text-main">
          {Icon && <Icon aria-hidden className="size-4 shrink-0 text-action-primary" />}
          {category ? categoryLabel(category) : t('Not available on this device')}
        </h2>
        <ul className="divide-y divide-line-control/60 overflow-hidden rounded-xl border border-line-control/60 bg-surface/40">
          {own.map(row)}
        </ul>
      </section>
    )
  }

  const chip = (category: Category | null, label: string, total: number) => (
    <button
      key={category ?? 'all'}
      type="button"
      aria-pressed={only === category}
      onClick={() => setFilter(category)}
      className="flex h-7 items-center gap-1 rounded-full border border-line-control/60 px-2.5 text-[12px] text-secondary hover:bg-state-hover aria-pressed:border-transparent aria-pressed:bg-state-selected aria-pressed:text-main"
    >
      {label}
      <span className="tabular-nums text-tertiary">{total}</span>
    </button>
  )

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <SectionHeader
          title={t('Vault')}
          description={t('Secrets encrypted on your own devices.')}
        />
        <Button
          type="button"
          size="sm"
          disabled={available.isPending}
          onClick={() => (on ? setChoosing(true) : setEditing({ category: 'key' }))}
        >
          <Plus aria-hidden className="size-4" />
          {t('Add')}
        </Button>
      </div>
      <CategoryPicker
        open={choosing}
        categories={CATEGORIES.filter((c) => c !== 'document' || documents.data === true)}
        onPick={(category) => {
          setChoosing(false)
          setEditing({ category })
        }}
        onClose={() => setChoosing(false)}
      />
      {editing && 'category' in editing && (
        <NewEntry
          key={editing.category}
          category={editing.category}
          entries={on}
          userId={userId}
          thisDeviceId={thisDeviceId}
          devices={devices}
          onSaved={saved}
          onItemSaved={savedItem}
          onCancel={() => setEditing(null)}
        />
      )}
      {editing && 'view' in editing && (
        <EntryForm
          key={editing.view.id}
          type={editing.view.type}
          editing={editing.view}
          onSaved={saved}
          onCancel={() => setEditing(null)}
        />
      )}
      {editing && 'item' in editing && (
        <VaultItemForm
          key={editing.item}
          userId={userId}
          thisDeviceId={thisDeviceId}
          devices={devices}
          replacing={editing.item}
          onSaved={savedItem}
          onCancel={() => setEditing(null)}
        />
      )}
      {failed.length > 0 && (
        <LoadFailed
          message={t('Couldn’t load your vault.')}
          onRetry={() => failed.forEach((read) => void read.refetch())}
        />
      )}
      {loading && !failed.length && <p className="text-[12.5px] text-tertiary">{t('Loading…')}</p>}
      {!loading && !failed.length && !lines.length && !editing && (
        <p className="text-[12.5px] text-tertiary">{t('Your vault is empty.')}</p>
      )}
      {lines.length > 0 && (
        <>
          <input
            type="search"
            aria-label={t('Search the Vault')}
            className={inputClasses}
            placeholder={t('Search the Vault')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {present.length > 1 && (
            <div
              role="group"
              aria-label={t('Filter by type')}
              className="mt-3 flex flex-wrap gap-2"
            >
              {chip(null, t('All'), lines.length)}
              {present.map((category) => chip(category, categoryLabel(category), count(category)))}
            </div>
          )}
          <div className="mt-5 space-y-5">
            {[...CATEGORIES, null].map(group)}
            {!shown.length && (
              <p className="text-[12.5px] text-tertiary">
                {t('Nothing matches.')}{' '}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSearch('')
                    setFilter(null)
                  }}
                >
                  {t('Clear filters')}
                </Button>
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
