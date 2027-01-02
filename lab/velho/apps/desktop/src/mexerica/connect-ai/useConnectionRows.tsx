import { useQuery } from '@tanstack/react-query'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { t } from '../../i18n'
import { isThisComputer } from '../../lib/agentName'
import { queryClient } from '../../lib/query/client'
import { runtimeInstancesQuery, runtimeQuotasQuery } from '../../lib/query/runtime'
import { programName } from '../ai-for-bots/model'

import { cardName } from './cardName'
import { ProviderLogo } from './logos/ProviderLogo'
import { PLAN_PROGRAMS } from './planPrograms'
import { useLegacyAiLinks } from './state'

import type { ConnectionRow } from './ConnectionList'
import type { PiConnections } from '../../../shared/mexerica/pi-connections'
import type { PlanProgram } from './planPrograms'
import type { ThisComputer } from '../../lib/agentName'
import type { RuntimeQuota } from '../../types/runtime'
import type { LocalEngine } from '../engine/contract'

type Profile = LocalEngine['profiles'][number]

const NONE: ReadonlyMap<string, RuntimeQuota> = new Map()

const isProgram = (provider: string): provider is PlanProgram =>
  (PLAN_PROGRAMS as readonly string[]).includes(provider)

/** This computer's connections as list rows: its keys and its signed-in subscriptions. */
export function useConnectionRows({
  teamId,
  here,
  profiles,
  eligibility,
  subscriptions,
  pi,
  open,
}: {
  teamId?: string
  here: ThisComputer
  profiles: Profile[]
  eligibility: (profile: Profile) => ConnectionRow['eligibility']
  subscriptions: boolean
  /** The connections by key this computer's own agent keeps: one row, as they run in one agent. */
  pi?: PiConnections
  open: (profile: Profile) => void
}) {
  const instances = useQuery(
    {
      ...runtimeInstancesQuery(teamId ?? ''),
      enabled: Boolean(teamId && (subscriptions || pi?.connections.length)),
    },
    queryClient,
  )
  const { data: links } = useLegacyAiLinks()
  const quotas =
    useQuery(
      { ...runtimeQuotasQuery(teamId ?? ''), enabled: Boolean(teamId), refetchInterval: 60_000 },
      queryClient,
    ).data ?? NONE
  const served = (count: number) =>
    count === 1 ? t('Serves 1 model') : t('Serves {count} models', { count })

  const keys: ConnectionRow[] = [...profiles]
    .sort((a, b) => a.card.localeCompare(b.card) || (a.number ?? 1) - (b.number ?? 1))
    .map((profile) => {
      const state = eligibility(profile)

      return {
        runtimeId: profile.runtimeId,
        label: profile.label,
        detail: [
          state === 'ready'
            ? undefined
            : state === 'loading'
              ? t('Checking connection…')
              : state === 'error'
                ? t('Could not check the connection')
                : t('Unavailable right now'),
          profile.label === cardName(profile.card) ? undefined : cardName(profile.card),
          profile.models?.length ? served(profile.models.length) : undefined,
        ]
          .filter(Boolean)
          .join(' · '),
        logo: <ProviderLogo id={profile.card} name={cardName(profile.card)} />,
        open: () => open(profile),
        eligibility: state,
      }
    })
  const plans: ConnectionRow[] = subscriptions
    ? (instances.data ?? [])
        .filter(
          (row) =>
            row.kind === 'local' &&
            row.status === 'active' &&
            !row.deletion &&
            !row.notReady &&
            !row.local?.shared &&
            !row.local?.box &&
            row.local?.signedIn === true &&
            isProgram(row.provider) &&
            isThisComputer(here, { userId: row.local.ownerUserId, deviceId: row.local.deviceId }) &&
            (row.provider !== 'opencode' ||
              !row.local.instanceId ||
              (links !== undefined && !links.some((link) => link.runtimeId === row.id))),
        )
        .map((row) => ({
          runtimeId: row.id,
          label: programName(row.provider as PlanProgram),
          detail: t('Subscription'),
          eligibility: instances.isError
            ? ('error' as const)
            : row.local?.online && !row.local.probeError
              ? ('ready' as const)
              : ('unavailable' as const),
          logo: (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center">
              <AgentProviderIcon provider={row.provider} className="h-5 w-5 text-secondary" />
            </span>
          ),
        }))
    : []

  const agent = instances.data?.find((row) => row.id === pi?.runtimeId)
  const own: ConnectionRow[] =
    pi?.runtimeId && pi.connections.length
      ? [
          {
            runtimeId: pi.runtimeId,
            label: t('Access keys'),
            detail: pi.connections.map(({ name }) => name).join(' · '),
            eligibility: instances.isError
              ? 'error'
              : instances.isPending
                ? 'loading'
                : agent?.local?.online && agent.local.signedIn && !agent.local.probeError
                  ? 'ready'
                  : 'unavailable',
            logo: <ProviderLogo id="other" name={t('Access keys')} />,
          },
        ]
      : []

  const inventory = teamId && subscriptions ? instances.status : 'success'

  return { rows: [...own, ...keys, ...plans], quotas, inventory }
}
