// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import { KeyRound } from 'lucide-react'

import { SECRET_NAME } from '../../components/agent/panel/secretCardModel'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { hasComputer } from '../computer/here'
import { VaultInApp } from '../computer/VaultInApp'
import { MODAL_FOOTER_CLASS } from '../dialog/ModalLayout'

export function PastedSecretDialog({
  open,
  name,
  saving,
  onNameChange,
  onClose,
  onSendAnyway,
  onSave,
}: {
  open: boolean
  name: string
  saving: boolean
  onNameChange: (next: string) => void
  onClose: () => void
  onSendAnyway: () => void
  onSave: () => void
}) {
  const validName = SECRET_NAME.test(name)

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(next) => !next && onClose()}>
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
              {hasComputer() ? (
                <label className="mt-3 flex flex-col gap-1 text-[12.5px] text-secondary">
                  {t('Name in the Vault')}
                  <input
                    value={name}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) => onNameChange(event.target.value)}
                    className="rounded-md border border-line-control bg-surface px-2.5 py-1.5 font-mono text-[12.5px] text-main outline-none focus:border-line-focus"
                  />
                </label>
              ) : (
                <div className="mt-3">
                  <VaultInApp />
                </div>
              )}
            </div>
          </div>
          <div className={MODAL_FOOTER_CLASS}>
            <AlertDialogPrimitive.Close
              render={<Button type="button" variant="secondary" size="sm" />}
              disabled={saving}
            >
              {t('Cancel')}
            </AlertDialogPrimitive.Close>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={onSendAnyway}
            >
              {t('Send anyway')}
            </Button>
            {hasComputer() && (
              <Button type="button" size="sm" disabled={!validName || saving} onClick={onSave}>
                {saving ? t('Saving…') : t('Save to Vault')}
              </Button>
            )}
          </div>
        </AlertDialogPrimitive.Popup>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )
}
