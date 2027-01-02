import { useState } from 'react'
import { encode } from 'uqr'

import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'

import { waText } from './texts'
import { usePairingQr, useWhatsappChange } from './use-whatsapp'

import type { WhatsappCapabilities, WhatsappNumber } from './contract'

const PHONE = /^\d{8,15}$/u

/** The pairing QR, dark on white so any phone camera reads it (as in TOTP setup). */
function PairingQr({ text }: { text: string }) {
  const { size, data } = encode(text, { border: 2 })

  return (
    <svg
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      className="h-[200px] w-[200px] shrink-0 rounded-md bg-white"
      shapeRendering="crispEdges"
      role="img"
      aria-label={waText.qrLabel()}
    >
      {data.flatMap((row, y) =>
        row.map((dark, x) =>
          dark ? <rect key={`${String(x)}-${String(y)}`} x={x} y={y} width={1} height={1} /> : null,
        ),
      )}
    </svg>
  )
}

/** Linking a number by QR or by a code typed on the phone, as the server offers. */
export function WhatsappPairing({
  teamId,
  bot,
  number,
  capabilities,
}: {
  teamId: string
  bot: string
  number: WhatsappNumber
  capabilities: WhatsappCapabilities
}) {
  const change = useWhatsappChange(teamId, bot)
  const [mode, setMode] = useState<'qr' | 'code' | null>(null)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState<string | null>(null)
  const pairing = number.state === 'pairing'
  const qr = usePairingQr(teamId, bot, pairing && mode !== null)
  const ensurePairing = async () => {
    if (!pairing) await change.mutateAsync({ kind: 'pair' })
  }
  const start = (next: 'qr' | 'code') => {
    setMode(next)
    setCode(null)
    if (next === 'qr') ensurePairing().catch(() => setMode(null))
  }
  const askCode = async () => {
    if (!PHONE.test(phone)) return toast.error(waText.phoneInvalid())
    try {
      await ensurePairing()
      const answer = await change.mutateAsync({ kind: 'pairCode', phone })

      setCode((answer as { code: string }).code)
    } catch {
      // The toast already said it.
    }
  }
  const cancel = () => {
    setMode(null)
    setCode(null)
    if (pairing) change.mutate({ kind: 'disconnect', local: capabilities.disconnectLocal })
  }

  if (mode === 'qr' && (pairing || change.isPending))
    return (
      <div className="flex flex-col items-center gap-3 text-center text-[13px]">
        <p className="text-secondary">{waText.qrHelp()}</p>
        {qr ? <PairingQr text={qr} /> : <p className="text-secondary">{waText.qrWaiting()}</p>}
        <Button size="sm" variant="ghost" disabled={change.isPending} onClick={cancel}>
          {waText.cancel()}
        </Button>
      </div>
    )
  if (mode === 'code')
    return (
      <div className="space-y-2 text-[13px]">
        {code ? (
          <>
            <p className="text-secondary">{waText.codeHelp()}</p>
            <p className="text-center font-mono text-[22px] tracking-[0.2em] text-main">{code}</p>
          </>
        ) : (
          <>
            <label className="text-xs text-main" htmlFor={`${bot}-whatsapp-phone`}>
              {waText.phoneLabel()}
            </label>
            <InputGroup>
              <InputGroupInput
                id={`${bot}-whatsapp-phone`}
                className={`${fieldClass} h-9`}
                inputMode="numeric"
                autoComplete="off"
                value={phone}
                maxLength={15}
                onChange={(event) => setPhone(event.target.value.replace(/\D/gu, ''))}
              />
            </InputGroup>
            <Button
              size="sm"
              variant="primary"
              disabled={change.isPending}
              onClick={() => void askCode()}
            >
              {waText.getCode()}
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" disabled={change.isPending} onClick={cancel}>
          {waText.cancel()}
        </Button>
      </div>
    )

  return (
    <div className="flex flex-wrap gap-2">
      {capabilities.pairing.includes('qr') && (
        <Button size="sm" variant="primary" disabled={change.isPending} onClick={() => start('qr')}>
          {waText.pairQr()}
        </Button>
      )}
      {capabilities.pairing.includes('code') && (
        <Button
          size="sm"
          variant="secondary"
          disabled={change.isPending}
          onClick={() => start('code')}
        >
          {waText.pairCode()}
        </Button>
      )}
    </div>
  )
}
