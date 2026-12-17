import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { RUNTIME_INSTANCES_CHANGED, useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useThisComputer } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { agentTier } from '../../lib/agentName'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { connectAiLinksQuery, useConnectAiCard } from '../connect-ai/state'

import { otherEngine } from './choice'
import { EngineRecovery } from './EngineRecovery'
import { sameProviderProfiles } from './profileChoices'
import { useEngineOffer } from './useEngineOffer'

import type { EngineSwitch } from './contract'

type Props = {
  teamId: string
  bot: string
  runtimeId: string
  returnRuntimeId?: string
  model?: string
  owned: boolean
  embeddedBot?: boolean
  disabled?: boolean
}

export function EngineChoice({
  teamId,
  bot,
  runtimeId,
  model,
  owned,
  disabled,
  embeddedBot,
}: Props) {
  const { instances, loading, error } = useRuntimeInstances(teamId)
  const here = useThisComputer()
  const offer = useEngineOffer()
  const linked = useConnectAiCard(runtimeId)
  const [pending, setPending] = useState<EngineSwitch>()
  const change = useMutation(
    {
      mutationFn: (input: EngineSwitch) => window.api.engineChange(input),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        window.dispatchEvent(new Event('nuphos:conversation-runtime-moved'))
      },
      onSettled: () => {
        setPending(undefined)
        if (here)
          void queryClient.invalidateQueries({
            queryKey: connectAiLinksQuery(here.userId).queryKey,
          })
        void offer.refetch()
        window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
      },
      onError: (cause) =>
        toast.apiError(t('Could not switch engines'), cause, {
          fallback: t('Finish active tasks, approvals and routines before switching.'),
        }),
    },
    queryClient,
  )
  const active = instances.find((row) => row.id === runtimeId)

  if (
    embeddedBot &&
    owned &&
    !loading &&
    !error &&
    (!active ||
      active.local?.engine?.profileMissing ||
      (active.local?.online && active.local.signedIn === false))
  ) {
    return (
      <EngineRecovery
        key={bot}
        teamId={teamId}
        bot={bot}
        from={runtimeId}
        choices={
          here
            ? instances.filter(
                (row) =>
                  agentTier(row, here) === 'local' &&
                  row.provider === 'mexerica-engine' &&
                  offer.data,
              )
            : []
        }
        disabled={disabled || change.isPending}
        onRecover={(input) => change.mutateAsync(input)}
      />
    )
  }
  if (!active?.local) return null
  const embedded = active.provider === 'mexerica-engine'
  const embeddedName = t('Mexerica Engine — included and tested')
  const externalName = t('OpenCode — installed on this computer')
  const profiles = owned ? sameProviderProfiles(active, instances, offer.data, here) : []
  const targetProfile = profiles.find(
    (row) => row.value === pending?.runtimeId && row.value !== runtimeId,
  )
  const profileChange =
    pending?.fromRuntimeId === runtimeId && pending.teamId === teamId && pending.sessionId === bot
      ? targetProfile
      : undefined
  const warning = t(
    'The bot starts a new session. Your conversation stays here. Only this bot changes.',
  )

  if (profiles.some((row) => row.value !== runtimeId)) {
    return (
      <div className="space-y-2 px-3 pb-3 text-xs">
        <p className="font-medium">{t('Connection for this Bot')}</p>
        <AppSelect
          ariaLabel={t('Connection for this Bot')}
          options={profiles}
          value={runtimeId}
          disabled={disabled || change.isPending}
          onValueChange={(value) => {
            if (value !== runtimeId)
              setPending({ teamId, sessionId: bot, fromRuntimeId: runtimeId, runtimeId: value })
          }}
        />
        <AppAlertDialog
          open={Boolean(profileChange) && !disabled}
          title={t('Move to {name}?', { name: profileChange?.label ?? '' })}
          description={warning}
          confirmLabel={t('Switch engine')}
          onClose={() => setPending(undefined)}
          onConfirm={async () => {
            if (pending && profileChange && !disabled && !change.isPending)
              await change.mutateAsync(pending).catch(() => {})
          }}
        />
      </div>
    )
  }
  const next =
    owned && offer.data && agentTier(active, here) === 'local'
      ? otherEngine(active, instances, offer.data, Boolean(linked), model)
      : undefined
  const current = active.local.engine
  const version = (v?: string) => (v ? t('Version {version}', { version: v }) : null)

  if (!next) {
    const name = embedded
      ? embeddedName
      : active.provider === 'pi'
        ? t('Pi — installed on this computer')
        : current?.origin === 'external'
          ? externalName
          : t('OpenCode — previous configuration')

    return (
      <div className="px-3 pb-2 text-xs text-secondary">
        {name} {version(current?.version)}
        {embedded && (!active.local.signedIn || !active.local.online || offer.isError) && (
          <p>{t('Engine unavailable')}</p>
        )}
      </div>
    )
  }
  const { id, available } = next
  const setup = id === 'external'
  const target = embedded ? externalName : embeddedName
  const valid =
    pending?.fromRuntimeId === runtimeId &&
    pending.teamId === teamId &&
    pending.sessionId === bot &&
    pending.runtimeId === id &&
    pending.model === model

  return (
    <div className="space-y-2 px-3 pb-3 text-xs">
      <p className="font-medium">
        {embedded ? t('Engine for this bot') : t('Try Mexerica Engine')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        {[true, false].map((included) => {
          const selected = embedded === included

          return (
            <div
              key={String(included)}
              className="flex min-w-0 flex-col gap-1 rounded-lg border border-line-control p-2"
              aria-current={selected}
            >
              <span className="font-medium text-main">
                {included ? embeddedName : externalName}
              </span>
              <span className="text-secondary">
                {version(selected ? current?.version : next.version)}
              </span>
              <span className="mb-auto text-tertiary">
                {included ? t('Updates with Mexerica') : t('Updated in Engines')}
              </span>
              {selected && <span className="py-1 font-medium text-success">{t('Current')}</span>}
              {!selected &&
                (available && id ? (
                  <Button
                    type="button"
                    className="!h-auto min-h-8 max-w-full !whitespace-normal py-1.5 text-xs [overflow-wrap:anywhere]"
                    size="sm"
                    disabled={disabled || change.isPending}
                    onClick={() =>
                      setPending({
                        teamId,
                        sessionId: bot,
                        fromRuntimeId: runtimeId,
                        runtimeId: id,
                        model,
                      })
                    }
                  >
                    {included
                      ? t('Use Mexerica Engine')
                      : setup
                        ? t('Set up OpenCode')
                        : t('Use OpenCode')}
                  </Button>
                ) : (
                  <span>{t('No engine connection')}</span>
                ))}
            </div>
          )
        })}
      </div>
      {change.isError && <p role="status">{t('Your bot keeps its current engine.')}</p>}
      <AppAlertDialog
        open={valid && available && !disabled}
        title={t('Switch this bot to {engine}?', { engine: target })}
        description={
          setup
            ? `${warning} ${t(
                'This installs OpenCode if needed and connects it to the same AI. Your personal profile stays separate.',
              )}`
            : warning
        }
        confirmLabel={t('Switch engine')}
        onClose={() => setPending(undefined)}
        onConfirm={async () => {
          if (valid && available && !disabled && !change.isPending)
            await change.mutateAsync(pending).catch(() => {})
        }}
      />
    </div>
  )
}
