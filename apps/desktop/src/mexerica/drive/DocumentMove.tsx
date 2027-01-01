import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { Session } from './EditorSession'

/** Explains why a group is read-only and lets the payer drop the copies a move left behind. */
export function DocumentMove({ session, canMove }: { session: Session; canMove: boolean }) {
  const { head, ready } = session
  const [confirming, setConfirming] = useState(false)
  const leftovers = canMove && head.canMove ? (head.leftovers ?? 0) : 0
  const movable = canMove && head.canMove && head.payerLeft

  if (!head.payerLeft && !leftovers) return null

  async function drop() {
    if (await session.move(true)) setConfirming(false)
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line-control px-5 py-2 text-xs">
      {head.payerLeft && (
        <p role="status" className="mr-auto text-warning">
          {t(
            "The owner of this channel left the team. The channel stays read-only until the documents move to the team owner's place.",
          )}
        </p>
      )}
      {movable && (
        <Button size="xs" disabled={!ready} onClick={() => void session.move()}>
          {t('Move to my place')}
        </Button>
      )}
      {leftovers > 0 && (
        <Button
          size="xs"
          variant="secondary"
          className="ml-auto"
          disabled={!ready}
          onClick={() => setConfirming(true)}
        >
          {t('Delete old copies')}
        </Button>
      )}
      <ConfirmDialog
        open={confirming && leftovers > 0}
        title={t('Delete old copies?')}
        description={t(
          'The document already uses the copies in your place. The {n} old copies will be deleted for good.',
          { n: leftovers },
        )}
        confirmLabel={t('Delete old copies')}
        destructive
        onConfirm={drop}
        onClose={() => {
          if (!session.pending) setConfirming(false)
        }}
      />
    </div>
  )
}
