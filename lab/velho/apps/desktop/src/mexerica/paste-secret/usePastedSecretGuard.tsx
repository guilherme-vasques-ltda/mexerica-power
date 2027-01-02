// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { atlasError } from '../../api/errors'
import { insertTextIntoEditor } from '../../components/agent/panel/composerSerialize'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { vaultItemsQuery } from '../../lib/query/vault'
import { vaultSaveTarget } from '../vault-card/vaultSecretModel'
import { isVaultConfirmDeclined } from '../vault-confirm-contract'

import { detectPastedSecrets, isValidSecretName } from './detectPastedSecrets'
import { detectSecret, replaceInEditor } from './detectSecret'
import { PastedSecretChips } from './PastedSecretChips'
import { PastedSecretDialog } from './PastedSecretDialog'
import { savePastedSecretBatch } from './savePastedSecrets'

import type { PastedSecretItem } from './detectPastedSecrets'
import type { DetectedSecret } from './detectSecret'
import type { RefObject } from 'react'

type Held = DetectedSecret & { send: () => void }

/**
 * Intercepts pasted keys as inline reviewable chips before they enter the editor, and keeps
 * the MEP-528 send-time modal as a safety fallback. Values stay in memory only until saved to
 * the Vault, pasted as text, discarded, or cleared on draft change/unmount.
 */
export function usePastedSecretGuard(
  editor: RefObject<HTMLDivElement | null>,
  syncEmpty: () => void,
  draftKey?: string,
) {
  const [held, setHeld] = useState<Held | null>(null)
  const [name, setName] = useState('')
  const [pending, setPending] = useState<PastedSecretItem[]>([])
  const [activeDraftKey, setActiveDraftKey] = useState(draftKey)
  const heldRef = useRef<Held | null>(null)
  const pendingRef = useRef<PastedSecretItem[]>([])
  const draftKeyRef = useRef(draftKey)
  const mountedRef = useRef(true)
  const nextIdRef = useRef(1)

  // Drop in-memory secret values immediately when switching drafts.
  if (activeDraftKey !== draftKey) {
    setActiveDraftKey(draftKey)
    setPending([])
    setHeld(null)
  }

  useEffect(() => {
    heldRef.current = held
    pendingRef.current = pending
    draftKeyRef.current = draftKey
  }, [held, pending, draftKey])
  const queryClient = useQueryClient()
  const userId = useCurrentUser()?.id
  const vaultQuery = useQuery({
    ...vaultItemsQuery(userId ?? ''),
    enabled: Boolean(userId) && pending.length > 0,
  })
  const vaultNames = useMemo(
    () => new Set((vaultQuery.data ?? []).map((item) => item.name)),
    [vaultQuery.data],
  )

  const invalidateVault = () =>
    queryClient.invalidateQueries({ predicate: (q) => q.queryKey[2] === 'vault' })

  const save = useMutation({
    gcTime: 0,
    mutationFn: async ({ item }: { item: string }) => {
      const secret = heldRef.current

      if (!secret) return { item, replaced: false }
      const [status, items] = await Promise.all([api.vaultStatus(), api.vaultItems()])
      const target = vaultSaveTarget(status, items, item)

      if (!target)
        throw atlasError({
          code: 'vault_desktop',
          message: t('Turn on the Vault on this computer in Settings first.'),
        })
      if (target.updatedAt)
        throw atlasError({
          code: 'vault_desktop',
          message: t('A secret with this name already exists. Pick another name.'),
        })
      await api.vaultSet(item, secret.value, target.deviceIds, null)
      const replaced =
        mountedRef.current && editor.current
          ? replaceInEditor(editor.current, secret.value, item)
          : false

      return { item, replaced }
    },
    onSuccess: ({ item, replaced }) => {
      if (!mountedRef.current) return
      syncEmpty()
      setHeld(null)
      toast.success(
        t('Saved {name}', { name: item }),
        replaced
          ? t('The message now names it instead of the value. Review it and send.')
          : t('Remove the value from the message before you send it.'),
      )
    },
    onSettled: () => {
      save.reset()
      void invalidateVault()
    },
    onError: (err) => {
      if (!isVaultConfirmDeclined(err))
        toast.apiError(t('Could not save it to the Vault'), err, {
          fallback: t('Check your connection and try again.'),
        })
    },
  })

  const saveBatch = useMutation({
    gcTime: 0,
    mutationFn: ({ ids }: { ids: readonly number[]; startedDraftKey: string | undefined }) => {
      const idSet = new Set(ids)
      const items = pendingRef.current.filter((item) => idSet.has(item.id))

      return savePastedSecretBatch(items, {
        vaultStatus: () => api.vaultStatus(),
        vaultItems: () => api.vaultItems(),
        vaultSet: (item, value, deviceIds, updatedAt) =>
          api.vaultSet(item, value, deviceIds, updatedAt),
      })
    },
    onSuccess: ({ saved, failed }, { startedDraftKey }) => {
      const sameDraft = mountedRef.current && draftKeyRef.current === startedDraftKey

      if (saved.length > 0) {
        if (sameDraft && editor.current) {
          const currentText = editor.current.textContent ?? ''
          const needsSpace = currentText.length > 0 && !/\s$/.test(currentText)
          const names = (needsSpace ? ' ' : '') + saved.map((item) => item.name).join(' ')

          insertTextIntoEditor(editor.current, names)
          syncEmpty()
        }
        if (sameDraft) {
          const savedIds = new Set(saved.map((item) => item.id))

          setPending((prev) => prev.filter((item) => !savedIds.has(item.id)))
        }
        toast.success(
          saved.length === 1
            ? t('Saved {name}', { name: saved[0].name })
            : t('Saved {count} keys to the Vault', { count: saved.length }),
          sameDraft
            ? t('The message now names them instead of their values. Review it and send.')
            : undefined,
        )
      }
      const real = failed.filter((f) => !isVaultConfirmDeclined(f.error))

      if (real.length > 0)
        toast.apiError(t('Could not save it to the Vault'), real[0].error, {
          fallback: t('Check your connection and try again.'),
        })
    },
    onSettled: () => {
      saveBatch.reset()
      void invalidateVault()
    },
    onError: (err) => {
      if (!isVaultConfirmDeclined(err))
        toast.apiError(t('Could not save it to the Vault'), err, {
          fallback: t('Check your connection and try again.'),
        })
    },
  })

  const clearPending = useCallback(() => {
    setPending([])
    pendingRef.current = []
    saveBatch.reset()
  }, [saveBatch])

  useEffect(() => {
    saveBatch.reset()
    save.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
      pendingRef.current = []
      heldRef.current = null
    }
  }, [])

  /** True when `text` is held for the person's choice; `send` sends it as it is. */
  function hold(text: string, send: () => void): boolean {
    const found = detectSecret(text)

    if (!found) return false
    setName(found.suggestedName)
    setHeld({ ...found, send })

    return true
  }

  /** Extracts pasted secrets into chips and returns the remaining plain text to insert. */
  function onPaste(raw: string): string {
    const batch = detectPastedSecrets(raw)

    if (!batch) return raw
    const added = batch.secrets.map((secret) => ({ ...secret, id: nextIdRef.current++ }))

    setPending((prev) => [...prev, ...added])

    return batch.remainingText
  }

  function handleRename(id: number, nextName: string) {
    if (!isValidSecretName(nextName)) return
    setPending((prev) => prev.map((item) => (item.id === id ? { ...item, name: nextName } : item)))
  }

  function handleRemove(id: number) {
    setPending((prev) => prev.filter((item) => item.id !== id))
  }

  function handlePastePlain(id: number) {
    const target = pending.find((item) => item.id === id)

    if (!target) return
    if (editor.current) {
      insertTextIntoEditor(editor.current, target.text)
      syncEmpty()
    }
    setPending((prev) => prev.filter((item) => item.id !== id))
  }

  const close = () => !save.isPending && setHeld(null)
  const chips = (
    <PastedSecretChips
      items={pending}
      vaultNames={vaultNames}
      busy={saveBatch.isPending}
      onRename={handleRename}
      onRemove={handleRemove}
      onPastePlain={handlePastePlain}
      onSaveAll={() =>
        pending.length > 0 &&
        saveBatch.mutate({
          ids: pending.map((item) => item.id),
          startedDraftKey: draftKey,
        })
      }
      onDiscardAll={clearPending}
    />
  )
  const dialog = (
    <PastedSecretDialog
      open={held !== null}
      name={name}
      saving={save.isPending}
      onNameChange={setName}
      onClose={close}
      onSendAnyway={() => {
        const send = held?.send

        setHeld(null)
        send?.()
      }}
      onSave={() => held && save.mutate({ item: name })}
    />
  )

  return {
    hold,
    dialog,
    chips,
    onPaste,
    clearPending,
    hasSecretDraft: pending.length > 0 || held !== null,
  }
}
