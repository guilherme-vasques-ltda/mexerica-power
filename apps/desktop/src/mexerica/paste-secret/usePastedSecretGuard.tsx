// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { insertTextIntoEditor } from '../../components/agent/panel/composerSerialize'
import { SECRET_NAME } from '../../components/agent/panel/secretCardModel'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { vaultItemsQuery } from '../../lib/query/vault'
import { MODAL_FOOTER_CLASS } from '../dialog/ModalLayout'
import { vaultSaveTarget } from '../vault-card/vaultSecretModel'

import { detectPastedSecrets, isValidSecretName } from './detectPastedSecrets'
import { detectSecret, replaceInEditor } from './detectSecret'
import { PastedSecretChips } from './PastedSecretChips'
import { savePastedSecretBatch } from './savePastedSecrets'

import type { PastedSecretItem } from './detectPastedSecrets'
import type { DetectedSecret } from './detectSecret'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'

type Held = DetectedSecret & { send: () => void }

const BYPASS_WINDOW_MS = 500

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
  const [pendingState, setPendingState] = useState<{
    key: string | undefined
    items: PastedSecretItem[]
  }>({ key: draftKey, items: [] })
  const pending = pendingState.key === draftKey ? pendingState.items : []
  const setPending = useCallback(
    (update: PastedSecretItem[] | ((prev: PastedSecretItem[]) => PastedSecretItem[])) => {
      setPendingState((prev) => {
        const current = prev.key === draftKey ? prev.items : []
        const next = typeof update === 'function' ? update(current) : update

        return { key: draftKey, items: next }
      })
    },
    [draftKey],
  )
  const nextIdRef = useRef(1)
  const bypassUntilRef = useRef(0)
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

  const clearPending = useCallback(() => {
    setPendingState({ key: draftKey, items: [] })
    bypassUntilRef.current = 0
  }, [draftKey])

  useEffect(
    () => () => {
      bypassUntilRef.current = 0
    },
    [],
  )

  const invalidateVault = () =>
    queryClient.invalidateQueries({ predicate: (q) => q.queryKey[2] === 'vault' })

  const save = useMutation({
    mutationFn: async ({ value, item }: { value: string; item: string }) => {
      const [status, items] = await Promise.all([api.vaultStatus(), api.vaultItems()])
      const target = vaultSaveTarget(status, items, item)

      if (!target) throw new Error(t('Turn on the Vault on this computer in Settings first.'))
      if (target.updatedAt)
        throw new Error(t('A secret with this name already exists. Pick another name.'))
      await api.vaultSet(item, value, target.deviceIds, null)
    },
    onSuccess: (_, { value, item }) => {
      const replaced = editor.current ? replaceInEditor(editor.current, value, item) : false

      syncEmpty()
      setHeld(null)
      toast.success(
        t('Saved {name}', { name: item }),
        replaced
          ? t('The message now names it instead of the value. Review it and send.')
          : t('Remove the value from the message before you send it.'),
      )
    },
    onSettled: invalidateVault,
    onError: (err) => toast.apiError(t('Could not save it to the Vault'), err),
  })

  const saveBatch = useMutation({
    mutationFn: (items: readonly PastedSecretItem[]) =>
      savePastedSecretBatch(items, {
        vaultStatus: () => api.vaultStatus(),
        vaultItems: () => api.vaultItems(),
        vaultSet: (item, value, deviceIds, updatedAt) =>
          api.vaultSet(item, value, deviceIds, updatedAt),
      }),
    onSuccess: ({ saved, failed }) => {
      if (saved.length > 0) {
        const savedIds = new Set(saved.map((item) => item.id))
        const names = saved.map((item) => item.name).join(' ')

        if (editor.current) {
          insertTextIntoEditor(editor.current, names)
          syncEmpty()
        }
        setPending((prev) => prev.filter((item) => !savedIds.has(item.id)))
        toast.success(
          saved.length === 1
            ? t('Saved {name}', { name: saved[0].name })
            : t('Saved {count} keys to the Vault', { count: saved.length }),
          t('The message now names them instead of their values. Review it and send.'),
        )
      }
      if (failed.length > 0) toast.apiError(t('Could not save it to the Vault'), failed[0].error)
    },
    onSettled: invalidateVault,
    onError: (err) => toast.apiError(t('Could not save it to the Vault'), err),
  })

  /** True when `text` is held for the person's choice; `send` sends it as it is. */
  function hold(text: string, send: () => void): boolean {
    const found = detectSecret(text)

    if (!found) return false
    setName(found.suggestedName)
    setHeld({ ...found, send })

    return true
  }

  /** Marks a short bypass window when the person presses Cmd/Ctrl+Shift+V. */
  function onKeyDown(e: ReactKeyboardEvent<HTMLElement>) {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'v') {
      bypassUntilRef.current = Date.now() + BYPASS_WINDOW_MS
    }
  }

  /** Extracts pasted secrets into chips and returns the remaining plain text to insert. */
  function onPaste(raw: string): string {
    if (Date.now() <= bypassUntilRef.current) {
      bypassUntilRef.current = 0

      return raw
    }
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
  const validName = SECRET_NAME.test(name)
  const chips = (
    <PastedSecretChips
      items={pending}
      vaultNames={vaultNames}
      busy={saveBatch.isPending}
      onRename={handleRename}
      onRemove={handleRemove}
      onPastePlain={handlePastePlain}
      onSaveAll={() => pending.length > 0 && saveBatch.mutate(pending)}
      onDiscardAll={clearPending}
    />
  )
  const dialog = (
    <AlertDialogPrimitive.Root open={held !== null} onOpenChange={(open) => !open && close()}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Backdrop className="fixed inset-0 z-modal bg-[var(--modal-scrim)]" />
        <AlertDialogPrimitive.Popup className="fixed left-1/2 top-1/2 z-modal flex w-[440px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-line-control bg-surface-raised shadow-[shadow:var(--surface-shadow-raised)] outline-none">
          <div className="flex items-start gap-3 px-5 py-4">
            <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-muted text-primary">
              <KeyRound className="size-4" strokeWidth={2} />
            </div>
            <div className="min-w-0 flex-1">
              <AlertDialogPrimitive.Title className="text-[14px] font-semibold text-main">
                {t('This looks like a key or password')}
              </AlertDialogPrimitive.Title>
              <AlertDialogPrimitive.Description className="mt-1 text-[13px] leading-relaxed text-secondary">
                {t(
                  'Sent in the chat, the AI sees its value. Save it to your Vault instead, and Bots use it by name.',
                )}
              </AlertDialogPrimitive.Description>
              <label className="mt-3 flex flex-col gap-1 text-[12.5px] text-secondary">
                {t('Name in the Vault')}
                <input
                  value={name}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => setName(event.target.value)}
                  className="rounded-md border border-line-control bg-surface px-2.5 py-1.5 font-mono text-[12.5px] text-main outline-none focus:border-line-focus"
                />
              </label>
            </div>
          </div>
          <div className={MODAL_FOOTER_CLASS}>
            <AlertDialogPrimitive.Close
              render={<Button type="button" variant="secondary" size="sm" />}
              disabled={save.isPending}
            >
              {t('Cancel')}
            </AlertDialogPrimitive.Close>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={save.isPending}
              onClick={() => {
                const send = held?.send

                setHeld(null)
                send?.()
              }}
            >
              {t('Send anyway')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!validName || save.isPending}
              onClick={() => held && save.mutate({ value: held.value, item: name })}
            >
              {save.isPending ? t('Saving…') : t('Save to Vault')}
            </Button>
          </div>
        </AlertDialogPrimitive.Popup>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )

  return { hold, dialog, chips, onKeyDown, onPaste, clearPending }
}
