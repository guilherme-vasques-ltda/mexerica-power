// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { openAgentChat, readRemotes, serviceName } from './agentChat'
import { KeyForm, Picker } from './AgentConnectForms'
import { PersonalCapy } from './PersonalCapy'
import { bridgeCall, useExternalBots, useExternalCapabilities } from './useExternalBots'

import type { AgentProviderId, AgentRemote } from '../../../shared/mexerica/bot-bridge'

type Step =
  | { kind: 'loading' }
  | { kind: 'key'; refused?: boolean }
  | { kind: 'pick'; remotes: AgentRemote[] }
  | { kind: 'failed' }

const TITLES: Record<AgentProviderId, () => string> = {
  capy: () => t('Talk to a Capy Captain'),
  devin: () => t('Talk to Devin'),
}

/**
 * Paste the key once, then pick who to talk to; the chat opens on the list of chats. With
 * `keyOnly`, only the key: the dialog closes once the new key is accepted.
 */
type AgentDialogProps = {
  teamId: string
  provider: AgentProviderId
  keyOnly?: boolean
  onClose: () => void
  onCreated: (channel: string) => void
}

export function AgentConnectDialog(props: AgentDialogProps) {
  const offer = useExternalCapabilities(props.teamId)

  if (props.provider === 'capy' && !props.keyOnly && offer.personalCapy === 3)
    return <PersonalCapy teamId={props.teamId} onClose={props.onClose} />

  return <LinkedChatDialog {...props} />
}

function LinkedChatDialog({
  teamId,
  provider,
  keyOnly = false,
  onClose,
  onCreated,
}: AgentDialogProps) {
  const external = useExternalBots(teamId)
  const [step, setStep] = useState<Step>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const sending = useRef(false)

  useEffect(() => {
    let live = true

    void load().then((next) => {
      if (live) setStep(next)
    })

    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, provider])

  return (
    <Modal
      open
      title={keyOnly ? t('{service} key', { service: serviceName(provider) }) : TITLES[provider]()}
      appearance="prompt"
      width={480}
      focusFirstControl={false}
      onClose={() => {
        if (!sending.current) onClose()
      }}
    >
      <div className="titlebar-no-drag space-y-4 px-5 pt-1 pb-5 text-[13px]">
        {step.kind === 'loading' && (
          <p role="status" className="text-secondary">
            {t('Loading…')}
          </p>
        )}
        {step.kind === 'failed' && (
          <div role="alert" className="space-y-3">
            <p className="text-status-danger">
              {t('Could not reach {service}. Try again in a moment.', {
                service: serviceName(provider),
              })}
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={() => void retry()}>
              {t('Try again')}
            </Button>
          </div>
        )}
        {step.kind === 'key' && (
          <KeyForm
            provider={provider}
            refused={step.refused}
            busy={busy}
            onSubmit={(key, org) => void connect(key, org)}
          />
        )}
        {step.kind === 'pick' && (
          <Picker
            provider={provider}
            remotes={step.remotes}
            chats={chatsByRemote()}
            busy={busy}
            onOpen={(remote) => void open(remote)}
            onShow={(channel) => onCreated(channel)}
            onDisconnect={() => setConfirm(true)}
          />
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('Disconnect {service}?', { service: serviceName(provider) })}
        description={t(
          'Mexerica deletes the key and stops these chats. The key still exists in {service}: delete it there too if you no longer use it.',
          { service: serviceName(provider) },
        )}
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={async () => {
          await run(async () => {
            await bridgeCall(teamId, { kind: 'agent-disconnect', provider })
            await external.refresh()
            setStep({ kind: 'key' })
            setConfirm(false)
          }, t('Could not disconnect'))
        }}
        onClose={() => setConfirm(false)}
      />
    </Modal>
  )

  function chatsByRemote() {
    return new Map(
      external.links.flatMap((link) => {
        const chat = link.conversations.find((grant) => grant.kind === 'direct')

        return link.providerId === provider && link.agent?.remote && chat
          ? [[link.agent.remote, chat.channel] as const]
          : []
      }),
    )
  }

  async function load(): Promise<Step> {
    if (keyOnly) return { kind: 'key' }
    try {
      const status = await bridgeCall<{ provider: string; connected: boolean }[]>(teamId, {
        kind: 'agent-status',
      })

      if (!status.some((item) => item.provider === provider && item.connected))
        return { kind: 'key' }

      return {
        kind: 'pick',
        remotes: readRemotes(await bridgeCall(teamId, { kind: 'agent-remotes', provider })),
      }
    } catch (error) {
      return refusedKey(error) ? { kind: 'key', refused: true } : { kind: 'failed' }
    }
  }

  async function retry() {
    setStep({ kind: 'loading' })
    setStep(await load())
  }

  async function connect(key: string, org: string) {
    await run(
      async () => {
        await bridgeCall(teamId, {
          kind: 'agent-connect',
          provider,
          key,
          ...(provider === 'devin' ? { org } : {}),
        })
        await external.refresh()
        if (keyOnly) onClose()
        else setStep(await load())
      },
      t('Could not connect {service}', { service: serviceName(provider) }),
    )
  }

  async function open(remote: AgentRemote) {
    await run(async () => {
      const channel = await openAgentChat(teamId, provider, remote)

      onCreated(channel)
    }, t('Could not open the chat'))
  }

  async function run(action: () => Promise<void>, failure: string) {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      await action()
    } catch (error) {
      if (refusedKey(error)) setStep({ kind: 'key', refused: true })
      else
        toast.apiError(failure, error, {
          safeDescription: (code) =>
            code === 'bridge_conflict'
              ? t('You reached the limit of 12 external chats. Disconnect one to open another.')
              : t('Could not reach {service}. Try again in a moment.', {
                  service: serviceName(provider),
                }),
        })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
}

const refusedKey = (error: unknown) =>
  error instanceof Error && /agent_unauthorized|Chave recusada/u.test(error.message)
