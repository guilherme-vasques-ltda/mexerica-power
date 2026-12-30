// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { Check, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useLocalRuntimeState } from '../../hooks/useLocalRuntimeState'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { isThisComputer } from '../../lib/agentName'
import { AdvancedAddress } from '../../mexerica/runtime-login/AdvancedAddress'
import { agentProvider } from '../../types/runtime'

import { isCustomProviderAgent, ownSignIn, pendingInstance } from './agentPresentation'
import { Stepper } from './BoxAgentSetupParts'
import { agentNameTaken, defaultAgentName } from './boxPresentation'
import { draftIncomplete, draftValue, providerDraft } from './customProviderDraft'
import { CustomProviderFields } from './CustomProviderFields'
import { RuntimeLoginBody } from './RuntimeLoginBody'
import { RuntimeLoginActions } from './RuntimeLoginDialog'
import { Field } from './shared'
import { inputClasses } from './styles'
import { useRuntimeLogin } from './useRuntimeLogin'

import type { CustomProviderAgent } from '../../api'
import type { AgentDevice, DeviceAgentInstance, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'
import type { ComponentProps, ComponentType } from 'react'

const FORM = 'box-agent-setup-form'

/**
 * A new agent on a Box, in one dialog: its settings, then its sign-in. It exists only once
 * signed in: made pending when the settings are confirmed, and removed again unless the
 * sign-in succeeds. `onDone` gets its runtime id when it does. An OpenCode on this computer may
 * take a provider of its own instead, which saved there stands in for the sign-in. On this
 * computer, the sign-in its own Claude Code or Codex CLI has is one way to sign in: it lists that
 * agent again instead (#6501).
 */
export function BoxAgentSetup({
  teamId,
  device,
  provider,
  agents,
  onDone,
  frame: Frame = Modal,
}: {
  teamId: string
  device: AgentDevice
  provider: LocalAgentProvider
  agents: RuntimeInstance[]
  onDone: (runtimeId: string | null) => void
  /** Shows it in place of the dialog, as on a page of its own. */
  frame?: ComponentType<ComponentProps<typeof Modal>>
}) {
  const { label, account } = agentProvider(provider)
  const [name, setName] = useState(() => defaultAgentName(agents, provider))
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<DeviceAgentInstance | null>(null)
  const [ready, setReady] = useState<false | 'account' | 'key' | 'unknown'>(false)
  const [draft, setDraft] = useState(() => providerDraft(undefined, 'none'))
  const [providerError, setProviderError] = useState<string | null>(null)
  const left = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const instance = useMemo(() => created && pendingInstance(created, device), [created, device])
  const here = useThisComputer()
  const { deviceId } = device
  const onThisComputer = isThisComputer(here, { userId: device.ownerUserId, deviceId })
  // On this computer, a provider of the runtime's own can stand in for its sign-in. Antigravity's
  // is set in its details once it is added.
  const ownProvider =
    isCustomProviderAgent(provider) && provider !== 'antigravity' && onThisComputer
      ? provider
      : undefined
  const local = useLocalRuntimeState()
  const ownable = ownSignIn(local, provider) && onThisComputer
  const adopting = useRef(false)
  const custom = draft.kind === 'none' ? undefined : ownProvider
  const blocked =
    creating ||
    !name.trim() ||
    (custom !== undefined && draftIncomplete(draft, false, custom === 'opencode'))
  const login = useRuntimeLogin(teamId, ready ? null : instance, setReady, true)
  const taken = agentNameTaken(agents, name)
  const remove = (instanceId: string) => {
    void api
      .boxRemoveAgent(deviceId, teamId, instanceId)
      .catch((cause: unknown) =>
        toast.apiError(t('Could not remove the unfinished runtime'), cause),
      )
  }
  const create = async () => {
    const chosen = name.trim()

    setCreating(true)
    try {
      // The provider's own name is the default the agent has without one.
      const agent = await api.boxCreateAgent(
        deviceId,
        teamId,
        provider,
        chosen === label ? undefined : chosen,
      )

      if (left.current) remove(agent.instanceId)
      else if (custom) await saveProvider(custom, agent)
      else setCreated(agent)
    } catch (cause) {
      if (!left.current)
        toast.apiError(t('Could not add {name}', { name: label }), cause, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      setCreating(false)
    }
  }

  /** Saving the provider keeps the agent; a refusal removes it again, with the form left as typed. */
  const saveProvider = async (cli: CustomProviderAgent, agent: DeviceAgentInstance) => {
    setProviderError(null)
    try {
      await api.localRuntimeSetCustomProvider(cli, draftValue(draft), agent.instanceId)
    } catch (cause) {
      remove(agent.instanceId)
      setProviderError(parseAtlasError(cause).message)

      return
    }
    if (left.current) return remove(agent.instanceId)
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    setCreated(agent)
    setReady('account')
  }

  /** This computer's own sign-in lists its agent again, under the id it had; the new one goes. */
  const linkOwnSignIn = async () => {
    if (!created || adopting.current || !ownable) return
    adopting.current = true
    try {
      if (!(await login.cancel()) || left.current) return
      await api.localRuntimeAdopt(provider, local?.agents[provider]?.terminalOffer)
      remove(created.instanceId)
      setCreated(null)
      setReady('account')
    } catch (cause) {
      login.restart()
      toast.apiError(t("Could not use this computer's sign-in"), cause)
    } finally {
      adopting.current = false
    }
  }

  const leave = async () => {
    if (created && ready) {
      onDone(created.runtimeId)

      return
    }
    if (created) {
      if (!(await login.cancel())) return
      remove(created.instanceId)
    }
    left.current = true
    onDone(null)
  }

  // Continue unmounts with step 1, so focus moves into the sign-in.
  useEffect(() => {
    if (created) body.current?.focus()
  }, [created])

  return (
    <Frame
      open
      onClose={() => void leave()}
      title={
        ready
          ? t('{name} runtime added', { name: label })
          : created
            ? t('Sign in with {account}', { account })
            : t('New {name} runtime', { name: label })
      }
      description={t('{name} · {computer}', { name: label, computer: device.label })}
      headerLeading={
        <span className="mr-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line-control">
          <AgentProviderIcon provider={provider} className="h-5 w-5" />
        </span>
      }
      headerDivider={Boolean(ready)}
      closeOnBackdrop={false}
      footer={
        ready ? (
          <div className="flex justify-end px-5 py-3">
            <Button size="sm" onClick={() => void leave()}>
              {t('Done')}
            </Button>
          </div>
        ) : created ? (
          <RuntimeLoginActions state={login} onClose={() => void leave()} />
        ) : (
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button size="sm" variant="secondary" onClick={() => void leave()}>
              {t('Cancel')}
            </Button>
            <Button size="sm" type="submit" form={FORM} disabled={blocked}>
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {creating ? t('Starting {name}…', { name: label }) : t('Continue')}
            </Button>
          </div>
        )
      }
    >
      {!ready && <Stepper step={created ? 1 : 0} />}
      {ready ? (
        <div className="flex flex-col items-center gap-2 px-5 py-8 text-center" role="status">
          <span className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-success text-white">
            <Check className="h-6 w-6" strokeWidth={3} />
          </span>
          <p className="text-[15px] font-medium text-main">
            {ready === 'key'
              ? t('API key saved')
              : ready === 'account'
                ? t('{name} is ready on {computer}', { name: label, computer: device.label })
                : t('Done')}
          </p>
          <p className="text-[13px] text-secondary">
            {ready === 'key'
              ? t('The connection is checked on the first request.')
              : ready === 'account'
                ? t('Bots and tasks can now run on it.')
                : null}
          </p>
        </div>
      ) : instance ? (
        <div
          ref={body}
          tabIndex={-1}
          className="space-y-5 p-5 outline-none"
          role="status"
          aria-live="polite"
        >
          <RuntimeLoginBody
            teamId={teamId}
            instance={instance}
            state={login}
            device={device}
            onVault={() => setReady('account')}
            {...(ownable ? { onOwnSignIn: () => void linkOwnSignIn() } : {})}
          />
        </div>
      ) : (
        <form
          id={FORM}
          className="space-y-4 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!blocked) void create()
          }}
        >
          <Field
            label={t('Name')}
            hint={
              taken
                ? t('Another runtime on this computer already has this name.')
                : t(
                    'How this runtime appears on the computer and when choosing a runtime for a Bot or task.',
                  )
            }
          >
            <input
              aria-label={t('Runtime name')}
              className={inputClasses}
              value={name}
              maxLength={100}
              required
              autoFocus
              spellCheck={false}
              autoComplete="off"
              disabled={creating}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          {ownProvider && (
            <AdvancedAddress provider={ownProvider} set={draft.kind !== 'none'}>
              <CustomProviderFields
                modal
                provider={ownProvider}
                draft={draft}
                error={providerError}
                onChange={setDraft}
              />
            </AdvancedAddress>
          )}
        </form>
      )}
    </Frame>
  )
}
