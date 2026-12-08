// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MfaCodeForm } from './MfaCodeForm'
import { Modal } from './Modal'

import type { ComponentProps, ReactNode } from 'react'

/** A dialog that asks for an authenticator or recovery code before an action. */
export function MfaCodeDialog({
  open,
  title,
  description,
  submitLabel,
  onSubmit,
  onPasskey,
  onClose,
  layer,
}: {
  open: boolean
  title: string
  description: ReactNode
  submitLabel: string
  /** Throws when the code is refused, which keeps the dialog open. */
  onSubmit: (code: string) => Promise<void>
  onPasskey?: () => Promise<void>
  onClose: () => void
  layer?: ComponentProps<typeof Modal>['layer']
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      appearance="prompt"
      width={400}
      // A stray click must not drop a code that is being checked.
      closeOnBackdrop={false}
      layer={layer}
    >
      {open && (
        <div className="titlebar-no-drag px-5 pt-1 pb-5">
          <MfaCodeForm submitLabel={submitLabel} onSubmit={onSubmit} onPasskey={onPasskey} />
        </div>
      )}
    </Modal>
  )
}
