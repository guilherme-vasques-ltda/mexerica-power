import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { vaultItemsQuery } from '../../lib/query/vault'
import { isVaultConfirmDeclined } from '../vault-confirm-contract'

import { ENTRY_FIELDS, fieldLabel } from './entryTypes'
import { TotpPanel } from './TotpPanel'

import type { EntryView } from './contract'

/** How long a revealed value stays on screen. */
export const REVEAL_MS = 20_000

/** One opened entry: shown fields, masked ones revealed one at a time, copy, edit and delete. */
export function EntryDetail({
  id,
  revision,
  onEdit,
  onRemoved,
}: {
  id: string
  /** The revision listed: a new one (an edit here or elsewhere) opens the entry again. */
  revision: number
  onEdit: (view: EntryView) => void
  onRemoved: () => void
}) {
  const open = useQuery({
    queryKey: ['vault-entry', id, revision],
    queryFn: () => window.api.vaultEntryOpen(id),
    gcTime: 0,
  })
  // Revealed values live here only, never in the query cache, and go after REVEAL_MS.
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [deleting, setDeleting] = useState(false)
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), [])

  if (open.isPending) return <p className="mt-2 text-[12.5px] text-tertiary">{t('Loading…')}</p>
  if (open.isError) {
    return <p className="mt-2 text-[12.5px] text-tertiary">{t('Could not open the item')}</p>
  }
  const view = open.data
  const hide = (field: string) => setRevealed(({ [field]: _, ...rest }) => rest)

  async function reveal(field: string) {
    if (field in revealed) return hide(field)
    try {
      const value = await window.api.vaultEntryReveal(id, field)

      setRevealed((r) => ({ ...r, [field]: value }))
      clearTimeout(timers.current[field])
      timers.current[field] = setTimeout(() => hide(field), REVEAL_MS)
    } catch (err) {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not open the item'), err)
    }
  }
  async function saveCopy() {
    try {
      if (await window.api.vaultEntrySaveFileCopy(id)) toast.success(t('Copy saved.'))
    } catch (err) {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not save the copy'), err)
    }
  }
  async function copy(field: string) {
    try {
      await window.api.vaultEntryCopy(id, field)
      toast.success(t('Copied. The clipboard clears in 30 seconds.'))
    } catch (err) {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not copy'), err)
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      {view.alias && (
        <p className="text-[12px] text-tertiary">
          {t('Name for Bots')}: <span className="text-main">{view.alias}</span>
        </p>
      )}
      {ENTRY_FIELDS[view.type].map((spec) => {
        const plain = view.shown[spec.id]
        const masked = view.masked.includes(spec.id)

        if (plain === undefined && !masked) return null

        return (
          <div key={spec.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[12px] text-tertiary">{fieldLabel(spec.id)}</p>
              <p className="font-mono text-[13px] break-all whitespace-pre-wrap text-main">
                {plain ?? revealed[spec.id] ?? '••••••••'}
              </p>
            </div>
            {masked && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void reveal(spec.id)}
              >
                {spec.id in revealed ? t('Hide') : t('Show')}
              </Button>
            )}
            <Button type="button" size="sm" variant="secondary" onClick={() => void copy(spec.id)}>
              {t('Copy')}
            </Button>
          </div>
        )
      })}
      {view.file && (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-tertiary">{fieldLabel('file')}</p>
            <p className="truncate text-[13px] text-main">{view.file.name}</p>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={() => void saveCopy()}>
            {t('Save a copy…')}
          </Button>
        </div>
      )}
      {view.type === 'login' && <TotpPanel id={id} revision={view.revision} />}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" size="sm" variant="secondary" onClick={() => onEdit(view)}>
          {t('Edit')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setDeleting(true)}>
          {t('Delete')}
        </Button>
      </div>
      <ConfirmDialog
        open={deleting}
        title={t('Delete {name}?', { name: view.title })}
        description={t('Every device loses it. This cannot be undone.')}
        confirmLabel={t('Delete')}
        destructive
        onConfirm={() => {
          setDeleting(false)
          window.api
            .vaultEntryRemove(id, view.revision)
            .then(onRemoved)
            .catch((err: unknown) => toast.apiError(t('Could not delete the item'), err))
        }}
        onClose={() => setDeleting(false)}
      />
    </div>
  )
}

/** Copies a legacy secret into a new API key entry; the original stays as it is. */
export function LegacyCopy({ userId, onSaved }: { userId: string; onSaved: (id: string) => void }) {
  const items = useQuery(vaultItemsQuery(userId))
  const [name, setName] = useState('')

  if (!items.data?.length) return null

  return (
    <div className="flex w-full items-center gap-2">
      <AppSelect
        ariaLabel={t('Copy an old secret as an API key')}
        className="flex-1"
        value={name}
        placeholder={t('Copy an old secret as an API key')}
        onValueChange={setName}
        options={items.data.map((item) => ({ value: item.name, label: item.name }))}
      />
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!name}
        onClick={() => {
          window.api
            .vaultEntryFromLegacy(name, name)
            .then((result) => {
              if (!result.ok) return toast.error(t('Could not save the item'))
              toast.success(
                t('Copied {name} as an API key. The old secret stays as it is.', { name }),
              )
              onSaved(result.id)
            })
            .catch((err: unknown) => toast.apiError(t('Could not save the item'), err))
        }}
      >
        {t('Copy')}
      </Button>
    </div>
  )
}
