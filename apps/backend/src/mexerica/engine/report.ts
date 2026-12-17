import { z } from 'zod'

import { config } from '@/config'

import type { RegisteredAgent } from '@/lib/agent/devices/agent-registry'
import type { LocalAgentStatus } from '@/lib/agent/devices/local-runtime/protocol'

export const ENGINE = 'mexerica-engine'
export const ISOLATED_BOX_MODE = 'isolated-v1'
const mexericaEnginePlatforms = ['darwin', 'linux', 'win32']

export const engineCapabilities = () =>
  config.mexericaEngineEnabled
    ? {
        mexericaEngine: 1,
        ...(config.box.isolatedImage ? { mexericaEngineBox: ISOLATED_BOX_MODE } : {}),
        mexericaEnginePlatforms,
      }
    : {}
export const botEngineCapabilities = () => ({
  ...engineCapabilities(),
  ...(config.mexericaEngineEnabled && config.agent.engineScreenTest && { mexericaEngineScreen: 1 }),
  ...(config.mexericaEngineEnabled &&
    config.agent.engineResourcesTest && { mexericaEngineResources: 1 }),
  ...(config.mexericaEngineEnabled && config.agent.engineWorkspaceTest
    ? { mexericaEngineWorkspace: config.agent.engineTerminalTest ? 3 : 2 }
    : {}),
})
export const enginePlatform = (platform: string | undefined) =>
  config.mexericaEngineEnabled &&
  platform !== undefined &&
  mexericaEnginePlatforms.includes(platform)
export const ENGINE_INSTANCE = /^engine-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u
const version = /^v?\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/u

// Keep this extension out of the legacy CLI instance list, including in storage.
export const engineReport = z
  .object({
    version: z.literal(1),
    vps: z.literal(true).optional(),
    box: z.literal(true).optional(),
    build: z.string().max(64).regex(version),
    profiles: z
      .array(
        z
          .object({
            instanceId: z.string().regex(ENGINE_INSTANCE),
            label: z.string().trim().min(1).max(200),
            model: z.string().trim().min(1).max(200),
            sourceInstanceId: z.union([z.string().uuid(), z.literal('default')]).optional(),
            kind: z.enum(['card', 'managed']),
            ready: z.boolean(),
          })
          .refine((p) => p.sourceInstanceId !== 'default' || p.kind === 'managed'),
      )
      .max(100)
      .refine((rows) => new Set(rows.map((row) => row.instanceId)).size === rows.length),
  })
  .refine((value) => !value.vps || (!value.box && value.profiles.every((p) => !p.sourceInstanceId)))
  .refine(() => config.mexericaEngineEnabled)

type Report = z.infer<typeof engineReport>
export type EngineSummary = {
  origin: 'embedded' | 'external'
  vps?: true
  box?: true
  profileMissing?: true
  version: string
  sourceInstanceId?: string
  model?: string
  kind?: 'card' | 'managed'
}

export function externalVersion(
  provider: string,
  report: Pick<LocalAgentStatus, 'engineOrigin' | 'version'>,
) {
  if (
    !config.mexericaEngineEnabled ||
    (provider !== 'opencode' && provider !== 'pi') ||
    report.engineOrigin !== 'external' ||
    !report.version
  )
    return {}
  const prefix = provider + ' '
  const value = report.version.startsWith(prefix)
    ? report.version.slice(prefix.length)
    : report.version

  return version.test(value) ? { engine: { origin: 'external' as const, version: value } } : {}
}

export function engineProfiles(report?: Report, platform?: string): RegisteredAgent[] {
  if (!config.mexericaEngineEnabled || !report) return []

  return report.profiles.map(({ instanceId, label, ready, ...profile }) => ({
    provider: ENGINE,
    instanceId,
    label,
    signedIn: ready,
    engine: {
      origin: 'embedded',
      version: report.build,
      ...profile,
      ...(report.vps && platform === 'linux' ? { vps: true as const } : {}),
    },
  }))
}

export function engineStatus(report?: Report, id?: string): LocalAgentStatus | undefined {
  const profile = report?.profiles.find((entry) => entry.instanceId === id)

  if (!config.mexericaEngineEnabled || !report || !profile) return undefined

  const { model, ready } = profile

  return {
    cli: { installed: true, loggedIn: ready, apiKey: true },
    version: report.build,
    ...(ready
      ? {
          models: {
            models: [{ id: model, name: model }],
            defaultModel: model,
            controls: { [model]: { effort: [], fast: [] } },
          },
        }
      : {}),
  }
}

export function engineRefusal(
  report: Report | undefined,
  target: { instanceId?: string; userId: string; actorId: string; purpose: string },
) {
  const profile = report?.profiles.find((item) => item.instanceId === target.instanceId)

  if (
    !config.mexericaEngineEnabled ||
    target.userId !== target.actorId ||
    (target.purpose !== 'control' && target.purpose !== 'transport') ||
    !profile?.ready
  )
    return 'instance_missing'
}
