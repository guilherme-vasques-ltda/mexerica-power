// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A voluntary, one-shot proof that a saved conversation's direct Google or Grok model uses tools
// on its own route. The Main process confirms with the person and holds the key; nothing repeats.
import { Popover } from '@base-ui/react/popover'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, CircleAlert, FlaskConical, Loader2, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { cardName } from '../connect-ai/cardName'
import { openConnection } from '../connect-ai/openConnection'
import { useCardProfiles } from '../connect-ai/useCardProfiles'
import { useEngineOffer } from '../engine/useEngineOffer'

import { chosenModel, nativeConnection, proofStatus, proofText } from './native-tools-proof'

import type { SessionConfigState } from '../../api/session-config-types'
import type { NativeToolsStatus } from '../connect-ai/checks'
import type { LocalEngine } from '../engine/contract'

type Profile = LocalEngine['profiles'][number]
type Session = { sessionId: string; teamId: string; runtimeId?: string }

/** Shown only for a saved conversation on this person's own direct Google or Grok card. */
export function NativeToolsProof({
  session,
  config,
}: {
  session: Session
  config: SessionConfigState | null | undefined
}) {
  const here = useThisComputer()
  const offer = useEngineOffer()
  const { confirmed } = useCardProfiles(session.teamId, offer.data, here)
  const profile = nativeConnection(confirmed, session.runtimeId)
  const model = chosenModel(config)

  if (!profile || !model) return null

  return (
    <Proof
      key={`${session.sessionId}:${profile.instanceId}:${model}`}
      {...{ profile, model, teamId: session.teamId, chatId: session.sessionId }}
    />
  )
}

const TONES: Record<NativeToolsStatus, { Icon: typeof Check; tone: string }> = {
  ok: { Icon: Check, tone: 'text-success' },
  cancelled: { Icon: CircleAlert, tone: 'text-secondary' },
  unsupported: { Icon: CircleAlert, tone: 'text-warning' },
  route: { Icon: CircleAlert, tone: 'text-secondary' },
  unreached: { Icon: X, tone: 'text-error' },
  api: { Icon: X, tone: 'text-error' },
}

export function Proof({
  profile,
  model,
  teamId,
  chatId,
  defaultOpen = false,
}: {
  profile: Profile
  model: string
  teamId: string
  chatId: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const label = t('Test native tools')

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={<IconButton label={label} className="text-secondary" icon={<FlaskConical />} />}
      />
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-floating"
        >
          <Popover.Popup
            aria-label={label}
            style={{ transformOrigin: 'var(--transform-origin)' }}
            className="t-dropdown is-open w-80 max-w-[calc(100vw-24px)] rounded-lg border border-line-control/60 bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow)] outline-none"
          >
            <ProofDetail {...{ profile, model, teamId, chatId, open }} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function ProofDetail({
  profile,
  model,
  teamId,
  chatId,
  open,
}: {
  profile: Profile
  model: string
  teamId: string
  chatId: string
  open: boolean
}) {
  const provider = cardName(profile.card)
  const google = profile.card === 'google'
  const access = useQuery(
    {
      queryKey: ['google-access', teamId, profile.instanceId],
      queryFn: () => window.api.googleAccessRead(teamId, profile.instanceId),
      enabled: google && open,
      retry: false,
    },
    queryClient,
  )
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState<NativeToolsStatus>()
  const needsDeclaration =
    google &&
    !access.isError &&
    (access.data?.status === 'missing' ||
      access.data?.status === 'revoked' ||
      access.data?.status === 'outdated')

  const run = () => {
    setRunning(true)
    setStatus(undefined)
    void window.api
      .mexericaModelCheck({
        action: 'native-tools',
        teamId,
        chatId,
        instanceId: profile.instanceId,
        model,
      })
      .then(
        (result) => proofStatus(result?.status),
        () => 'api' as const,
      )
      .then((next) => {
        setStatus(next)
        setRunning(false)
      })
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="text-[13px] font-medium text-primary">{t('Test native tools')}</p>
        <p className="text-xs leading-5 text-secondary">
          {t(
            'Sends one made-up example to {provider} to see whether {model} calls a tool through this connection. No message or file from this conversation goes with it, the example tool does not run on this computer, and the test does not repeat.',
            { provider, model },
          )}
        </p>
        <p className="text-xs leading-5 text-secondary">
          {t(
            '{provider} may charge your account for this example. Mexerica asks you to confirm before sending.',
            { provider },
          )}
        </p>
      </div>
      {google && access.isPending ? (
        <p role="status" className="flex items-center gap-1.5 text-xs text-secondary">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t('Checking…')}
        </p>
      ) : needsDeclaration ? (
        <div className="space-y-2">
          <p className="text-xs leading-5 text-secondary">
            {t(
              'With Google, this test needs the professional-use declaration on this connection. Without it, this conversation keeps working as it does today.',
            )}
          </p>
          <Button
            size="sm"
            variant="secondary"
            type="button"
            onClick={() => openConnection(profile.instanceId)}
          >
            {t('Open the connection')}
          </Button>
        </div>
      ) : (
        <div className="flex justify-end">
          <Button size="sm" type="button" disabled={running} onClick={run}>
            {running ? t('Testing…') : t('Test')}
          </Button>
        </div>
      )}
      {status && <Result status={status} text={proofText(status, provider, model)} />}
    </div>
  )
}

function Result({ status, text }: { status: NativeToolsStatus; text: string }) {
  const { Icon, tone } = TONES[status]

  return (
    <p
      role={tone === 'text-error' ? 'alert' : 'status'}
      className={clsx('flex items-start gap-1.5 text-xs leading-5', tone)}
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      {text}
    </p>
  )
}
