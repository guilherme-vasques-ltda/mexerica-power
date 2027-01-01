import { z } from 'zod'

import { config } from '@/config'

import { responsesAttachmentsEnabled } from './responses-attachments'

import type { RegisteredAgent } from '@/lib/agent/devices/agent-registry'
import type { LocalAgentStatus } from '@/lib/agent/devices/local-runtime/protocol'

export const ENGINE = 'mexerica-engine'
const mexericaEnginePlatforms = ['darwin', 'linux', 'win32']

const cardsOff = () =>
  [
    ...(config.mexericaEngineImpossibl ? [] : ['impossibl']),
    ...(config.mexericaEngineConcentrate ? [] : ['concentrate']),
  ] as const

export const engineCapabilities = () =>
  config.mexericaEngineEnabled
    ? {
        mexericaEngine: 1,
        mexericaEnginePlatforms,
        mexericaEngineProfileSwitch: 1,
        mexericaEngineModelList: 1,
        ...(responsesAttachmentsEnabled() && {
          mexericaResponsesAttachments: 1,
          mexericaVideoAttachments: 1,
        }),
        ...(cardsOff().length && { mexericaEngineCardsOff: cardsOff() }),
      }
    : {}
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
    build: z.string().max(64).regex(version),
    profiles: z
      .array(
        z
          .object({
            instanceId: z.string().regex(ENGINE_INSTANCE),
            label: z.string().trim().min(1).max(200),
            model: z.string().trim().min(1).max(200),
            models: z.array(z.string().trim().min(1).max(200)).max(1000).optional(),
            sourceInstanceId: z.union([z.guid(), z.literal('default')]).optional(),
            publicSearchRevision: z.guid().optional(),
            /** Hidden from new choices by the owner; an Agent already on one keeps it. */
            hiddenModels: z
              .array(z.string().trim().min(1).max(200))
              .max(1000)
              .optional()
              .catch(undefined),
            decisionModels: z.array(z.string().trim().min(1).max(200)).max(8).optional(),
            /** The provider picked when the key was connected; older apps do not say. */
            company: z
              .string()
              .max(40)
              .regex(/^[a-z\d-]+$/u)
              .optional()
              .catch(undefined),
            kind: z.enum(['card', 'managed']),
            ready: z.boolean(),
            /** The connection Pi keeps there with the same key at the same address, never the key. */
            piConnection: z
              .string()
              .regex(/^key-[a-z\d-]{1,40}$/u)
              .optional()
              .catch(undefined),
            botTopicRelay: z
              .unknown()
              .transform((value) => (value === 1 ? (1 as const) : undefined))
              .optional(),
          })
          .refine((p) => p.sourceInstanceId !== 'default' || p.kind === 'managed'),
      )
      .max(100)
      .refine((rows) => new Set(rows.map((row) => row.instanceId)).size === rows.length),
  })
  .refine((value) => !value.vps || value.profiles.every((p) => !p.sourceInstanceId))
  .refine(
    (value) =>
      value.profiles.reduce(
        (total, profile) =>
          total +
          [
            ...(profile.models ?? []),
            ...(profile.hiddenModels ?? []),
            ...(profile.decisionModels ?? []),
          ].reduce((bytes, id) => bytes + id.length + 4, 0),
        0,
      ) <= 400_000,
  )
  .refine(() => config.mexericaEngineEnabled)

type Report = z.infer<typeof engineReport>
export type EngineSummary = {
  origin: 'embedded' | 'external'
  vps?: true
  profileMissing?: true
  version: string
  sourceInstanceId?: string
  publicSearchRevision?: string
  model?: string
  models?: string[]
  hiddenModels?: string[]
  /** How a person reads each model, where its id alone does not say. */
  modelNames?: Record<string, string>
  decisionModels?: string[]
  company?: string
  piConnection?: string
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

  const { model, models = [model], ready } = profile
  const defaultModel = models.includes(model) ? model : models[0]

  return {
    cli: { installed: true, loggedIn: ready, apiKey: true },
    version: report.build,
    ...(ready
      ? {
          models: {
            models: models.map((id) => ({ id, name: id })),
            defaultModel: defaultModel ?? model,
            controls: Object.fromEntries(models.map((id) => [id, { effort: [], fast: [] }])),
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
