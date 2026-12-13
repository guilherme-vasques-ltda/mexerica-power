import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { SECRET_NAME } from '../../components/agent/panel/secretCardModel'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { vaultSaveTarget } from '../vault-card/vaultSecretModel'

import { detectSecret, replaceInEditor } from './detectSecret'

import type { DetectedSecret } from './detectSecret'
import type { RefObject } from 'react'

type Held = DetectedSecret & { send: () => void }

/**
 * Holds a message that looks like it carries a key and asks first: save it to the Vault
 * (the message then names it instead), send it anyway, or go back to the draft. Nothing is
 * sent or dropped without the person's choice, and the text never leaves this computer.
 */
export function usePastedSecretGuard(editor: RefObject<HTMLElement | null>, syncEmpty: () => void) {
  const [held, setHeld] = useState<Held | null>(null)
  const [name, setName] = useState('')
  const queryClient = useQueryClient()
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
    onSettled: () => queryClient.invalidateQueries({ predicate: (q) => q.queryKey[2] === 'vault' }),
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

  const close = () => !save.isPending && setHeld(null)
  const validName = SECRET_NAME.test(name)
  const dialog = (
    <AlertDialogPrimitive.Root open={held !== null} onOpenChange={(open) => !open && close()}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Backdrop className="fixed inset-0 z-modal bg-black/40 backdrop-blur-sm" />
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
          <div className="flex items-center justify-end gap-2 border-t border-line-control bg-surface-sunken/60 px-5 py-3">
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

  return { hold, dialog }
}
