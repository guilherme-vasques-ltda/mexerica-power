// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import {
  isPendingRemoval,
  keepsAgent,
  registryKey,
  reportedAgents,
  withReport,
} from '@/lib/agent/devices/agent-registry'
import {
  deviceAccessDeps,
  deviceOwner,
  listAccessibleDevices,
} from '@/lib/agent/devices/box-access'
import {
  localRuntimeId,
  localRuntimeUrl,
  parseLocalRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { engineBoxPresence, engineBoxReport, engineBoxTunnel } from '@/mexerica/engine/box-tunnel'
import {
  ENGINE,
  enginePlatform,
  engineProfiles,
  engineStatus,
  externalVersion,
  ISOLATED_BOX_MODE,
} from '@/mexerica/engine/report'

import { localAgentSignIn, requireLocalAgentAccess } from './local-agent-access'
import { runtimeLabel } from './runtime-provider'
import { localRuntimeKind, runtimeGone } from './runtime-refusal'

import type { LocalRuntimeInstance } from './local-runtime-summary'
import type { RuntimeGoneReason } from './runtime-refusal'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'
import type { RegisteredAgent } from '@/lib/agent/devices/agent-registry'
import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { LocalAgentRef } from '@/lib/agent/devices/local-runtime/address'
import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'
import type {
  LocalAgentStatus,
  LocalRuntimeStatus,
} from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { EngineBoxTunnel } from '@/mexerica/engine/box-tunnel'

export type { LocalRuntimeInstance, LocalRuntimeSummary } from './local-runtime-summary'

export type LocalRuntimeCatalogDeps = {
  access: DeviceAccessDeps
  isMember: (userId: string, teamId: string) => Promise<boolean>
  getPresence: (userId: string, deviceId: string) => Promise<LocalRuntimePresence | null>
  getEnginePresence?: typeof engineBoxPresence
}

const defaultDeps: LocalRuntimeCatalogDeps = {
  access: deviceAccessDeps,
  isMember: (userId, teamId) => isActiveTeamMember(userId, teamId),
  getPresence: (userId, deviceId) => runtimePresenceStore().get(userId, deviceId),
}

/** Explicit instances never fall back to a provider's legacy default. */
export function reportedLocalAgent(
  status: LocalRuntimeStatus | undefined,
  ref: Pick<LocalAgentRef, 'provider' | 'instanceId'>,
): LocalAgentStatus | undefined {
  if (ref.provider === ENGINE) return engineStatus(status?.mexericaEngine, ref.instanceId)

  return ref.instanceId
    ? status?.instances?.find(
        (instance) => instance.instanceId === ref.instanceId && instance.provider === ref.provider,
      )
    : status?.agents[ref.provider]
}

/**
 * The agents this person may place a conversation on, in a team they belong to:
 * their own computers, the Boxes shared with them, and teammates' computers shared with them.
 */
export async function listOwnLocalRuntimes(
  teamId: string,
  userId: string,
  deps: LocalRuntimeCatalogDeps = defaultDeps,
): Promise<LocalRuntimeInstance[]> {
  if (!(await deps.isMember(userId, teamId))) return []
  const devices = await listAccessibleDevices(userId, teamId, deps.access)
  const listed = await Promise.all(
    devices.map(async (device): Promise<LocalRuntimeInstance[]> => {
      // A teammate's computer: the desktop's approval wait still reads its level.
      const shared = !device.box && deviceOwner(device) !== userId
      const presence = await deps.getPresence(device.userId, device.deviceId)
      const host = engineBoxTunnel(device)
      const isolated =
        host?.teamId === teamId && host.ownerId === userId
          ? await (deps.getEnginePresence ?? engineBoxPresence)(host)
          : null
      // Every agent this computer ever had signed in, plus whatever it reports now (an
      // added agent appears once signed in; until then only its sign-in reaches it).
      const known = new Map<string, RegisteredAgent>()
      const registered = new Set((device.agents ?? []).map(registryKey))
      // One removed while the computer was offline stays gone until the computer deletes it.
      const seen = [...(device.agents ?? []), ...reportedAgents(presence?.status)].filter(
        (row) => row.provider !== ENGINE && !isPendingRemoval(row, device.removedAgents ?? []),
      )

      for (const agent of seen)
        known.set(registryKey(agent), withReport(known.get(registryKey(agent)), agent))
      if (!shared && !device.box && enginePlatform(device.platform) && userId === device.userId) {
        const report = presence?.status?.mexericaEngine ?? device.mexericaEngine

        for (const profile of engineProfiles(report, device.platform))
          known.set(registryKey(profile), profile)
      }
      if (isolated) {
        const profiles = engineProfiles(engineBoxReport(isolated))

        for (const profile of profiles)
          if (profile.signedIn && profile.engine)
            known.set(registryKey(profile), {
              ...profile,
              engine: { ...profile.engine, box: true },
            })
      }
      // Hosts before #6501 report every installed CLI, including agents never signed in.
      const running = [...known.values()].filter(
        (agent) =>
          agent.instanceId ||
          presence?.status?.agentInventory ||
          registered.has(registryKey(agent)) ||
          agent.signedIn === true,
      )

      return Promise.all(
        running.map(async (agent): Promise<LocalRuntimeInstance> => {
          const { provider, instanceId, label } = agent
          const id = localRuntimeId({
            userId: device.userId,
            deviceId: device.deviceId,
            provider,
            instanceId,
          })
          const current = device.box && provider === ENGINE ? isolated : presence
          const reported = reportedLocalAgent(current?.status, agent)
          const engine =
            reported && provider !== ENGINE
              ? externalVersion(provider, reported).engine
              : agent.engine
          const added =
            instanceId && device.addedAgents?.find((entry) => entry.instanceId === instanceId)

          return {
            id,
            provider,
            label: `${label ?? runtimeLabel(provider)} in ${device.label}`,
            status: 'active',
            kind: 'local',
            createdAt: device.createdAt.toISOString(),
            local: {
              ownerUserId: deviceOwner(device),
              deviceId: device.deviceId,
              deviceLabel: device.label,
              ...(config.mexericaEngineEnabled && engine ? { engine } : {}),
              ...(provider === ENGINE && engine && presence?.status && !reported
                ? { engine: { ...engine, profileMissing: true as const } }
                : {}),
              ...(label ? { agentLabel: label } : {}),
              ...(current?.status?.desktopOpen === true && !(device.box && provider === ENGINE)
                ? { desktopOpen: true as const }
                : {}),
              ...(device.box
                ? {
                    box: {
                      provider: device.box.provider,
                      ...(device.box.credentialScope === 'engine-restricted'
                        ? { mode: ISOLATED_BOX_MODE }
                        : {}),
                    },
                  }
                : {}),
              ...(shared ? { shared: { level: 'full' as const } } : {}),
              ...(instanceId ? { instanceId } : {}),
              ...(added ? { addedBy: { userId: added.userId, at: added.at.toISOString() } } : {}),
              // Reachable right now; offline, the last report still says who is signed in.
              online: reported !== undefined,
              ...localAgentSignIn(device, agent, reported ? reported.cli.loggedIn : agent.signedIn),
              ...(reported?.cli.probeError ? { probeError: reported.cli.probeError } : {}),
              ...(reported?.accountKey ? { accountKey: reported.accountKey } : {}),
              ...(reported?.usage !== undefined
                ? {
                    usage: reported.usage,
                    ...(reported.usageAt ? { usageAt: reported.usageAt } : {}),
                  }
                : {}),
            },
          }
        }),
      )
    }),
  )

  return listed.flat()
}

/**
 * Checked on every turn and control call: someone who may use the computer, in a
 * team they still belong to.
 */
export async function resolveLocalRuntimeEndpoint(
  teamId: string,
  runtimeId: string,
  userId: string,
  /** `login` and `steer` use the control channel: `login` for the agent's own sign-in, so signed
   * out is fine; `steer` for new input to a running turn, so its sign-in must still be current. */
  purpose: 'transport' | 'steer' | 'control' | 'login',
  deps: LocalRuntimeCatalogDeps = defaultDeps,
): Promise<TeamRuntimeEndpoint & { runtimeId: string }> {
  const ref = parseLocalRuntimeId(runtimeId)
  const gone = (reason: RuntimeGoneReason, device?: AgentDevice) =>
    runtimeGone({
      reason,
      kind: ref && localRuntimeKind(ref, device),
      purpose,
    })

  if (!ref) throw gone('invalid_id')
  if (!(await deps.isMember(userId, teamId))) throw gone('not_member')
  const device = await requireLocalAgentAccess(userId, teamId, ref, purpose, deps.access).catch(
    (error: unknown) => {
      throw error instanceof AppError && error.status === 404 ? gone('no_access') : error
    },
  )

  if (device.userId !== ref.userId) throw gone('not_owner', device)
  if (isPendingRemoval(ref, device.removedAgents ?? [])) throw gone('pending_removal', device)
  let host: EngineBoxTunnel | undefined

  if (ref.provider === ENGINE) {
    if (purpose === 'login' || userId !== deviceOwner(device)) throw gone('no_access', device)
    if (device.box) {
      host = engineBoxTunnel(device)
      if (host?.ownerId !== userId || host.teamId !== teamId) throw gone('no_access', device)
    } else if (userId !== ref.userId || !enginePlatform(device.platform))
      throw gone('no_access', device)
  }
  const label = `${runtimeLabel(ref.provider)} in ${device.label}`
  const kept =
    ref.provider === ENGINE
      ? Boolean(
          !host &&
          device.mexericaEngine?.profiles.some((profile) => profile.instanceId === ref.instanceId),
        )
      : keepsAgent(ref, device)
  // An offline Box is not woken here: the session queue waits for it (queued-turn.ts).
  const presence = host
    ? await (deps.getEnginePresence ?? engineBoxPresence)(host)
    : await deps.getPresence(ref.userId, ref.deviceId)
  const agent = host
    ? engineStatus(engineBoxReport(presence), ref.instanceId)
    : reportedLocalAgent(presence?.status, ref)
  const offlineCause = presence ? 'agent_unreported' : 'no_presence' // logged by adopt_failed

  if (!agent && !kept && purpose !== 'login') throw gone('not_kept', device)
  // Signing in needs only the computer: an agent added a moment ago may not be in its last
  // report yet, and the host's own sign-in answers for it (the login retries while it starts).
  if (!presence || (!agent && purpose !== 'login'))
    throw new AppError(
      409,
      'runtime_offline',
      'The computer running this agent is offline. Open Nuphos on it with the local agent turned on.',
      // The placement just authorized: a send to an offline computer queues for it (queueForOfflineComputer).
      { runtimeId, deviceId: ref.deviceId, runtimeLabel: label, cause: offlineCause },
    )
  if (agent?.cli.probeError && purpose !== 'login')
    throw new AppError(409, 'runtime_not_installed', agent.cli.probeError)
  // Only new input needs the CLI signed in. Checking or stopping a turn does not, so a status
  // read still reaches a signed-out agent instead of reading as a runtime that is away.
  if (agent?.cli.loggedIn === false && (purpose === 'transport' || purpose === 'steer'))
    throw new AppError(
      409,
      'runtime_login_required',
      `Sign in to ${runtimeLabel(ref.provider)} from the Runtimes page before it can run conversations.`,
    )

  return {
    url: localRuntimeUrl(ref, teamId, userId),
    ...(host ? { tunnelUrl: localRuntimeUrl(ref, teamId, userId, host.installationId) } : {}),
    authKey: purpose === 'transport' ? 'transport' : 'control',
    runtimeId,
    external: true,
    local: { userId: ref.userId, deviceId: ref.deviceId },
    ...(ref.provider === 'claude-code' ? {} : { provider: ref.provider }),
    ...(!host && presence.status?.backendUrl ? { backendUrl: presence.status.backendUrl } : {}),
  }
}
