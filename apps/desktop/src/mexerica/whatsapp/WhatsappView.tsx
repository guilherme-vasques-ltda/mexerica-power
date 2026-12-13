import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'

import { RuntimeSelector } from '../../components/agent/panel/RuntimeSelector'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'

import { isLinked, KNOWN_RISK_NOTICE } from './contract'
import { ReadFailed } from './ReadFailed'
import { refusalText, stateText, waText } from './texts'
import { useWhatsappChange, useWhatsappNumber } from './use-whatsapp'
import { WhatsappContacts } from './WhatsappContacts'
import { WhatsappPairing } from './WhatsappPairing'
import { WhatsappSettings } from './WhatsappSettings'

import type { WhatsappCapabilities, WhatsappNumber } from './contract'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'

function RefusalNotice({ refusal }: { refusal: NonNullable<WhatsappNumber['turnRefusal']> }) {
  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-line-control px-3 py-2.5">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.8} />
      <div className="space-y-0.5 text-[13px]">
        <p className="font-medium text-main">{waText.refusalTitle()}</p>
        <p className="text-secondary">{refusalText[refusal.reason]()}</p>
      </div>
    </div>
  )
}

/** The number links only on a computer with Mexerica Desktop: the Bot's runtime is not one now. */
function HostNotice({ runtime }: { runtime?: RuntimeControl }) {
  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-line-control px-3 py-2.5">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.8} />
      <div className="min-w-0 flex-1 space-y-2 text-[13px]">
        <p className="font-medium text-main">{waText.hostMissingTitle()}</p>
        <p className="text-secondary">{waText.hostMissingBody()}</p>
        {runtime?.onSelect ? (
          <RuntimeSelector {...runtime} asRow />
        ) : (
          <p className="text-secondary">{waText.hostMissingWhere()}</p>
        )}
      </div>
    </div>
  )
}

function RiskNotice({
  version,
  pending,
  onAccept,
}: {
  version: number
  pending: boolean
  onAccept: () => void
}) {
  return (
    <div className="space-y-2 rounded-lg border border-line-control px-3 py-3 text-[13px]">
      <p className="font-medium text-main">{waText.riskTitle()}</p>
      {version === KNOWN_RISK_NOTICE ? (
        <>
          <p className="text-secondary">{waText.riskBody()}</p>
          <p className="text-secondary">{waText.riskBodyMore()}</p>
          <Button size="sm" variant="primary" disabled={pending} onClick={onAccept}>
            {waText.riskAccept()}
          </Button>
        </>
      ) : (
        <p className="text-secondary">{waText.riskOutdated()}</p>
      )}
    </div>
  )
}

/** The whole WhatsApp screen of one Bot: notice, linking, the number, its choices and disconnect. */
export function WhatsappView({
  teamId,
  bot,
  capabilities,
  runtime,
}: {
  teamId: string
  bot: string
  capabilities: WhatsappCapabilities
  /** The owner's control of the Bot's runtime, to move it to a computer with the Desktop. */
  runtime?: RuntimeControl
}) {
  const read = useWhatsappNumber(teamId, bot, true)
  const number = read.data
  const change = useWhatsappChange(teamId, bot)
  const [confirming, setConfirming] = useState(false)

  if (read.isError)
    return <ReadFailed text={waText.numberFailed()} onRetry={() => void read.refetch()} />
  if (!number) return null
  const linked = isLinked(number)
  const hostMissing = capabilities.host === true && number.hostReady === false && !linked

  return (
    <div className="space-y-4 px-4 py-3">
      {number.turnRefusal && <RefusalNotice refusal={number.turnRefusal} />}
      {!number.riskAccepted ? (
        <RiskNotice
          version={capabilities.riskNoticeVersion}
          pending={change.isPending}
          onAccept={() =>
            change.mutate({ kind: 'acceptRisk', version: capabilities.riskNoticeVersion })
          }
        />
      ) : (
        <>
          <div className="flex items-center justify-between gap-3 text-[13px]">
            <div className="min-w-0">
              <p className="text-secondary">{waText.number()}</p>
              <p className="truncate text-main">
                {number.maskedNumber ?? stateText[number.state]()}
                {number.maskedNumber && (
                  <span className="text-secondary"> · {stateText[number.state]()}</span>
                )}
              </p>
            </div>
            {(linked || number.state === 'needs-reconnect') && (
              <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
                {waText.disconnect()}
              </Button>
            )}
          </div>
          {capabilities.host && number.state === 'reconnecting' && (
            <div
              role="alert"
              className="flex gap-2 rounded-lg border border-line-control px-3 py-2.5"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.8} />
              <p className="text-secondary">{waText.hostPaused()}</p>
            </div>
          )}
          {capabilities.host && <p className="text-xs text-secondary">{waText.hostBridgeNote()}</p>}
          {hostMissing && <HostNotice runtime={runtime} />}
          {!linked && !hostMissing && (
            <WhatsappPairing
              teamId={teamId}
              bot={bot}
              number={number}
              capabilities={capabilities}
            />
          )}
          <WhatsappSettings teamId={teamId} bot={bot} number={number} capabilities={capabilities} />
          {capabilities.contacts && <WhatsappContacts teamId={teamId} bot={bot} />}
        </>
      )}
      <AppAlertDialog
        open={confirming}
        destructive
        title={waText.disconnectTitle()}
        description={waText.disconnectBody()}
        confirmLabel={waText.disconnect()}
        onConfirm={async () => {
          await change.mutateAsync({ kind: 'disconnect', local: capabilities.disconnectLocal })
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  )
}
