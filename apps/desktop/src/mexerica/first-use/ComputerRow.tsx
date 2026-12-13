import { Check, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { ComputerLink } from './readiness'

/**
 * This computer, said plainly: connected, connecting, or not, with one button to connect it.
 * Nothing about tunnels or sockets reaches the person.
 */
export function ComputerRow({
  link,
  marker = true,
}: {
  link: ComputerLink
  /** Whether it draws its own check or spinner; a line that has a marker of its own says no. */
  marker?: boolean
}) {
  const [busy, setBusy] = useState(false)

  const connect = async () => {
    setBusy(true)
    try {
      await window.api.mexericaConnectComputer()
    } catch (cause) {
      toast.apiError(t('Could not connect this computer'), cause, {
        fallback: t('Try again in a moment.'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-3 text-[13px]" role="status">
      {marker && link === 'ready' && (
        <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
      )}
      {marker && link === 'connecting' && (
        <Loader2 className="size-4 shrink-0 animate-spin text-tertiary" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1 text-main">
        {link === 'ready' && t('This computer is connected')}
        {link === 'connecting' && t('Connecting this computer…')}
        {link === 'down' && t('This computer is not connected')}
      </span>
      {link === 'down' && (
        <Button size="sm" disabled={busy} onClick={() => void connect()}>
          {t('Connect this computer')}
        </Button>
      )}
    </div>
  )
}
