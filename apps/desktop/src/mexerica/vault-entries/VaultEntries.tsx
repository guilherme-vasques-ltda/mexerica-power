import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'
import { vaultCard } from '../../views/settings/VaultDevices'

import { EntryDetail, LegacyCopy } from './EntryDetail'
import { EntryForm } from './EntryForm'
import { CREATABLE, typeLabel } from './entryTypes'

import type { EntryType, EntryView } from './contract'

const key = (userId: string) => ['user', userId, 'vault', 'entries'] as const

/**
 * Typed Vault entries (MEP-561), shown once the server keeps them. On open, and whenever a
 * device leaves the vault, the entries a departed device held are sealed again under new keys.
 */
export function VaultEntries({ userId, deviceIds }: { userId: string; deviceIds: string[] }) {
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
  const refresh = () => queryClient.invalidateQueries({ queryKey: key(userId) })
  const devicesKey = deviceIds.join(',')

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
  const [filter, setFilter] = useState<'' | EntryType>('')
  const [selected, setSelected] = useState<string | null>(null)
  const [creating, setCreating] = useState<EntryType | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [editing, setEditing] = useState<EntryView | null>(null)

  const shown = useMemo(
    () =>
      (list.data ?? []).filter(
        (entry) =>
          (!filter || entry.shown?.type === filter) &&
          (!search.trim() ||
            entry.shown?.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())),
      ),
    [list.data, filter, search],
  )

  if (!on) return null

  const done = (id: string) => {
    setCreating(null)
    setEditing(null)
    setSelected(id)
    void refresh()
  }

  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-[13.5px] font-medium text-main">{t('Entries')}</h2>
        <Button type="button" size="sm" onClick={() => setChoosing((c) => !c)}>
          {t('New entry')}
        </Button>
      </div>
      {choosing && (
        <div
          className={`${vaultCard} mb-3 flex flex-wrap gap-2`}
          role="group"
          aria-label={t('New entry')}
        >
          {CREATABLE.filter((type) => type !== 'document' || documents.data === true).map(
            (type) => (
              <Button
                key={type}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setChoosing(false)
                  setEditing(null)
                  setCreating(type)
                }}
              >
                {typeLabel(type)}
              </Button>
            ),
          )}
          <LegacyCopy userId={userId} onSaved={done} />
        </div>
      )}
      {creating && <EntryForm type={creating} onSaved={done} onCancel={() => setCreating(null)} />}
      {editing && (
        <EntryForm
          key={editing.id}
          type={editing.type}
          editing={editing}
          onSaved={done}
          onCancel={() => setEditing(null)}
        />
      )}
      <div className="mb-2 flex gap-2">
        <input
          aria-label={t('Search by title')}
          className={inputClasses}
          placeholder={t('Search by title')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <AppSelect
          ariaLabel={t('Filter by type')}
          className="w-56 shrink-0"
          value={filter}
          onValueChange={(value) => setFilter(value as '' | EntryType)}
          options={[
            { value: '', label: t('All types') },
            ...(['site', 'api_key', 'login', 'document', 'identity', 'note'] as EntryType[]).map(
              (type) => ({ value: type, label: typeLabel(type) }),
            ),
          ]}
        />
      </div>
      {list.isSuccess && list.data.length === 0 && (
        <p className="text-[12.5px] text-tertiary">{t('No entries yet.')}</p>
      )}
      {list.isSuccess && list.data.length > 0 && shown.length === 0 && (
        <p className="text-[12.5px] text-tertiary">
          {t('Nothing matches.')}{' '}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setSearch('')
              setFilter('')
            }}
          >
            {t('Clear filters')}
          </Button>
        </p>
      )}
      <div className="space-y-2">
        {shown.map((entry) => (
          <div key={entry.id} className={vaultCard}>
            <button
              type="button"
              className="flex w-full items-center gap-3 text-left"
              aria-expanded={selected === entry.id}
              disabled={!entry.shown}
              onClick={() => setSelected((s) => (s === entry.id ? null : entry.id))}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-main">
                  {entry.shown?.title ?? t('Not available on this device')}
                </span>
                <span className="block text-[12px] text-tertiary">
                  {entry.shown
                    ? typeLabel(entry.shown.type)
                    : t('Not shared with this device, or saved by a newer app.')}
                </span>
              </span>
            </button>
            {selected === entry.id && (
              <EntryDetail
                id={entry.id}
                revision={entry.revision}
                onEdit={(view) => {
                  setCreating(null)
                  setEditing(view)
                }}
                onRemoved={() => {
                  setSelected(null)
                  void refresh()
                }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
