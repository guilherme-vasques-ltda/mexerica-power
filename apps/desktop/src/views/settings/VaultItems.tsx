// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { vaultItemsQuery } from '../../lib/query/vault'
import { isVaultConfirmDeclined } from '../../mexerica/vault-confirm-contract'
import { personalReaders } from '../../mexerica/vault-readers'

import { inputClasses } from './styles'
import { vaultCard } from './VaultDevices'
import { VaultSharePicker } from './VaultSharePicker'

import type { VaultDevice, VaultItemSummary } from '../../types/vault'
import type { ReactNode } from 'react'

type Devices = { userId: string; thisDeviceId: string; devices: VaultDevice[] }

const useRefresh = (userId: string) => {
  const queryClient = useQueryClient()

  return () => queryClient.invalidateQueries({ queryKey: queryKeys.vaultItems(userId) })
}

/**
 * Saves an item by name. Each item is shared with the devices it picks (nuphos/nuphos#5088):
 * by default, the one that saves it.
 */
export function VaultItemForm({
  userId,
  thisDeviceId,
  devices,
  replacing = '',
  onlyNew = false,
  onSaved,
  onCancel,
}: Devices & {
  /** The item whose value is typed again. */
  replacing?: string
  /** Mexerica: a name the Vault already has is refused, never replaced (MEP-3041). */
  onlyNew?: boolean
  onSaved: (name: string) => void
  onCancel: () => void
}) {
  const items = useQuery(vaultItemsQuery(userId))
  const [name, setName] = useState(replacing)
  const [value, setValue] = useState('')
  // Picked for the item being saved; until then, what it is shared with now.
  const [picked, setPicked] = useState<string[] | null>(null)
  const existing = items.data?.find((item) => item.name === name.trim())
  const chosen = picked ?? existing?.deviceIds ?? [thisDeviceId]
  const valueRef = useRef<HTMLTextAreaElement>(null)
  const refresh = useRefresh(userId)

  const save = useMutation({
    // A change made elsewhere since the list was read is refused, then the list refreshes.
    mutationFn: () =>
      api.vaultSet(name.trim(), value, chosen, onlyNew ? null : (existing?.updatedAt ?? null)),
    onSuccess: () => {
      toast.success(t('Saved {name}', { name: name.trim() }))
      onSaved(name.trim())
    },
    onSettled: refresh,
    onError: (err) => {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not save the item'), err)
    },
  })

  return (
    <form
      className={`${vaultCard} mb-3 space-y-2`}
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <input
        aria-label={t('Name')}
        className={inputClasses}
        placeholder={t('Name, e.g. github-token')}
        value={name}
        maxLength={128}
        autoFocus={!replacing}
        onChange={(e) => {
          setName(e.target.value)
          setPicked(null)
        }}
      />
      <textarea
        ref={valueRef}
        aria-label={t('Value')}
        className={`${inputClasses} h-20 py-2 font-mono`}
        placeholder={t('Value')}
        value={value}
        autoFocus={Boolean(replacing)}
        onChange={(e) => setValue(e.target.value)}
      />
      <div>
        <p className="mb-1 text-[12px] text-tertiary">{t('Shared with')}</p>
        <VaultSharePicker
          variant="field"
          devices={devices}
          thisDeviceId={thisDeviceId}
          chosen={chosen}
          shared={existing?.deviceIds ?? []}
          onChange={setPicked}
          onReplaceValue={() => valueRef.current?.focus()}
        />
      </div>
      <p className="text-[12px] text-tertiary">
        {onlyNew
          ? existing &&
            t('Your Vault already has this name. Choose another, or pick it from the list.')
          : t('Saving an existing name replaces its value.')}
      </p>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={
            !name.trim() ||
            !value ||
            (onlyNew && Boolean(existing)) ||
            !personalReaders(devices, chosen, thisDeviceId).length ||
            save.isPending
          }
        >
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}

/** One opened item. Its value is read only when asked for, and never kept in the query cache. */
export function VaultItemDetail({
  userId,
  thisDeviceId,
  devices,
  item,
  onReplace,
  children,
}: Devices & { item: VaultItemSummary; onReplace: () => void; children?: ReactNode }) {
  const [read, setRead] = useState<{ value: string; updatedAt: string } | null>(null)
  // A value saved since is not the one that was read.
  const revealed = read?.updatedAt === item.updatedAt ? read.value : null
  const [deleting, setDeleting] = useState(false)
  const refresh = useRefresh(userId)
  const share = useMutation({
    // Saved on each toggle; the list is read again before the next one can be made.
    // Not confirmed on the device: nothing changes and nothing is said; the list reads it back.
    mutationFn: (ids: string[]) =>
      api.vaultShare(item.name, ids, item.updatedAt).catch((err: unknown) => {
        if (!isVaultConfirmDeclined(err)) throw err
      }),
    onSettled: refresh,
  })
  const remove = useMutation({
    mutationFn: () => api.vaultDelete(item.name),
    onSettled: refresh,
    onError: (err) => toast.apiError(t('Could not delete the item'), err),
  })

  async function reveal() {
    if (revealed !== null) return setRead(null)
    try {
      setRead({ value: await api.vaultGet(item.name), updatedAt: item.updatedAt })
    } catch (err) {
      if (!isVaultConfirmDeclined(err)) toast.apiError(t('Could not open the item'), err)
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <VaultSharePicker
        variant="chip"
        devices={devices}
        thisDeviceId={thisDeviceId}
        chosen={item.deviceIds}
        shared={item.deviceIds}
        onChange={(ids) => share.mutateAsync(ids)}
        onReplaceValue={onReplace}
      />
      {revealed !== null && (
        <pre className="max-h-40 overflow-auto rounded bg-surface-muted px-3 py-2 font-mono text-[12px] break-all whitespace-pre-wrap text-main">
          {revealed}
        </pre>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {children}
        <Button type="button" size="sm" variant="secondary" onClick={() => void reveal()}>
          {revealed === null ? t('Show') : t('Hide')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onReplace}>
          {t('Replace value')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setDeleting(true)}>
          {t('Delete')}
        </Button>
      </div>
      <ConfirmDialog
        open={deleting}
        title={t('Delete {name}?', { name: item.name })}
        description={t('Every device loses it. This cannot be undone.')}
        confirmLabel={t('Delete')}
        destructive
        onConfirm={() => {
          remove.mutate()
          setDeleting(false)
        }}
        onClose={() => setDeleting(false)}
      />
    </div>
  )
}
