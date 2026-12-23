import { HatGlasses } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { locale } from '../../i18n'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { oincognitoText } from './texts'
import { useReservedOffer } from './use-reserved-bots'

import type { OIncognitoPreview } from './client'

/**
 * The OIncognito model in "Start from a template": only where the server announces reserved Bots.
 * Picking it shows what will be created and creates it only on the owner's confirmation.
 * Asking again returns the same Bot.
 */
export function OIncognitoRow({
  teamId,
  onOpen,
}: {
  teamId: string
  onOpen: (sessionId: string) => void
}) {
  const offered = useReservedOffer()
  const [open, setOpen] = useState(false)

  if (!offered) return null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-start gap-3 rounded-xl border border-line-control p-3 text-left hover:bg-[var(--sidebar-overlay-hover)]"
      >
        <HatGlasses aria-hidden className="size-10 shrink-0 p-2 text-secondary" strokeWidth={1.5} />
        <span className="min-w-0 space-y-0.5">
          <span className="block font-medium">{oincognitoText.name()}</span>
          <span className="block text-secondary">{oincognitoText.summary()}</span>
        </span>
      </button>
      {open && <OIncognitoDialog teamId={teamId} onClose={() => setOpen(false)} onOpen={onOpen} />}
    </>
  )
}

function OIncognitoDialog({
  teamId,
  onClose,
  onOpen,
}: {
  teamId: string
  onClose: () => void
  onOpen: (sessionId: string) => void
}) {
  const [preview, setPreview] = useState<OIncognitoPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => {
    let current = true

    window.api
      .mexericaOincognitoPreview(teamId, locale)
      .then((next) => current && setPreview(next))
      .catch(() => current && setError(true))

    return () => {
      current = false
    }
  }, [teamId])

  async function create() {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      const made = await window.api.mexericaOincognitoCreate(teamId, locale)

      onOpen(made.sessionId)
      onClose()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  const ready = preview?.exists ? oincognitoText.open() : oincognitoText.create()
  const label = busy ? oincognitoText.creating() : ready

  return (
    <Modal open title={oincognitoText.title()} width={460} onClose={onClose}>
      <ModalBody className="space-y-3 text-primary">
        <p>{oincognitoText.intro()}</p>
        <ul className="list-disc space-y-1 pl-5 text-secondary">
          <li>{oincognitoText.reserved()}</li>
          <li>{oincognitoText.access()}</li>
        </ul>
        {preview?.exists ? (
          <p>{oincognitoText.exists()}</p>
        ) : (
          preview && (
            <details>
              <summary className="cursor-pointer text-secondary">
                {oincognitoText.instructionsLabel()}
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-xs text-secondary">
                {preview.plan.instructions}
              </p>
            </details>
          )
        )}
        {!preview && !error && <p className="text-secondary">{oincognitoText.loading()}</p>}
        {error && (
          <p role="alert" className="text-status-danger">
            {oincognitoText.failed()}
          </p>
        )}
      </ModalBody>
      <ModalFooter>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {oincognitoText.cancel()}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!preview || busy}
          onClick={() => void create()}
        >
          {label}
        </Button>
      </ModalFooter>
    </Modal>
  )
}
