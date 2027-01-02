// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the minimax/custom providers add their lines */
import { z } from 'zod'
import { engineReport } from '@/mexerica/engine/report'
import { memoryLimitSchema } from '@/mexerica/machine-memory/limit'
import { boxMetricsSchema } from '../metrics-schema'
import { agentUpdateSchema } from './agent-update-schema'
import { localUsageSchema } from './usage-schema'
import type { TunnelPurpose } from './tunnel-purpose'
export type { TunnelPurpose }
export const RUNTIME_ACCESS_REVOKED = 'Your access to this computer was removed'

export const LOCAL_AGENT_PROVIDERS = [
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'opencode',
  'dsh',
  'hermes',
  'pi',
  'cursor',
  'codebuddy',
  'minimax',
  'custom',
] as const
export type LocalAgentProvider = (typeof LOCAL_AGENT_PROVIDERS)[number] | 'mexerica-engine'

const controlChoicesSchema = z
  .array(
    z.object({
      value: z.string().max(100),
      name: z.string().max(200),
      // Claude names the level its "default" stands for here.
      description: z.string().max(200).optional(),
    }),
  )
  .max(100)
  // DeepSeek Harness offers "Provider default" as an empty value, the same as setting none:
  // nothing to pick, and one such choice must not cost the agent its whole model list.
  .transform((choices) => choices.filter(({ value }) => value))

/** Off and each speed the agent offers (Fast, Ultrafast). Older probes sent on/off as a boolean. */
export const fastChoicesSchema = z.union([
  z.boolean().transform((on) =>
    on
      ? [
          { value: 'on', name: 'On' },
          { value: 'off', name: 'Off' },
        ]
      : [],
  ),
  controlChoicesSchema,
])
const modelControlsSchema = z.object({
  effort: controlChoicesSchema,
  fast: fastChoicesSchema,
  defaultFast: z.string().max(100).optional(),
  defaultEffort: z.string().max(100).optional(),
})

export const runtimeModelsSchema = z
  .array(
    z.object({
      id: z.string().min(1).max(500),
      name: z.string().min(1).max(200),
      description: z.string().max(1000).optional(),
    }),
  )
  .max(500)
/** What the computer's agent advertises before any conversation. */
export const localModelCatalogSchema = z.object({
  models: runtimeModelsSchema,
  // Empty on a controls-only report, which names no model to default to.
  defaultModel: z.string().max(500),
  controls: z.record(z.string().max(500), modelControlsSchema),
  /** The runtime offered settings but no model list; its controls sit under `default`. */
  controlsOnly: z.literal(true).optional(),
  /** The computer read this agent's models and the read failed, so this emptiness is
   *  not a list still on its way and nobody should be told to wait for one. */
  failed: z.literal(true).optional(),
})
/** One agent the computer is running right now; absent from `agents` when it is not. */
const localAgentStatusSchema = z.object({
  engineOrigin: z.literal('external').optional().catch(undefined),
  cli: z.object({
    installed: z.boolean(),
    loggedIn: z.boolean().nullable(),
    /** Signed in with an API key rather than an account; never the key itself. */
    apiKey: z.boolean().optional().catch(undefined),
    /** Mexerica: it came with the computer's app or CLI, and updates with it. */
    bundled: z.boolean().optional().catch(undefined),
    /** An added agent's CLI being installed by the computer, or why that failed. */
    installing: z.boolean().optional().catch(undefined),
    installError: z.string().max(500).optional().catch(undefined),
    probeError: z.string().max(500).optional().catch(undefined),
    /** Mexerica (MEP-2914): Hermes getting its dependencies, or having failed to. */
    preparation: z.enum(['running', 'failed']).optional().catch(undefined),
  }),
  version: z.string().max(200).optional(),
  // Never fatal, like usage: a catalog over its bounds costs the model picker,
  // not the computer's presence.
  models: localModelCatalogSchema.optional().catch(undefined),
  /** The provider's own usage body, as the computer read it with its own
   *  credential, narrowed to the fields runtime-quota normalizes. Unknown keys
   *  are stripped rather than rejected: a provider may add a window, and this
   *  must not be a way to relay anything else to the rest of the team. */
  // Never fatal: usage is decoration, and a reading that does not fit must not
  // cost the computer its whole heartbeat.
  usage: localUsageSchema.optional().catch(undefined),
  /** When that computer read it. Codex reports its windows as offsets from the
   *  moment it was asked, so normalizing against anything else drifts. */
  usageAt: z.string().max(40).optional().catch(undefined),
  /** The account whose quota it spends, as a hash only that computer can make.
   *  16-hex keys came from computers that named the person, not the quota, so they are dropped. */
  accountKey: z.optional(z.string().regex(/^[0-9a-f]{20}$/u)).catch(undefined),
  /** It answers through the service of who makes it. Absent from older apps: then it is not known. */
  makersService: z.literal(true).optional().catch(undefined),
})

export type LocalAgentStatus = z.infer<typeof localAgentStatusSchema>

export const agentInstanceSchema = z.object({
  instanceId: z.guid(),
  provider: z.enum(LOCAL_AGENT_PROVIDERS),
  label: z.string().trim().min(1).max(200),
  /** Pending until its first sign-in; only ready agents are listed. Absent from older hosts. */
  state: z.enum(['pending', 'ready']).optional(),
  vault: z.literal(true).optional(),
})
export type AgentInstance = z.infer<typeof agentInstanceSchema>
export const localAgentInstanceStatusSchema = localAgentStatusSchema.merge(agentInstanceSchema)
export const localRuntimeStatusSchema = z.object({
  mexericaEngine: engineReport.optional().catch(undefined),
  agentInstances: z.boolean().optional(),
  /** Its own agents it lists, each removable for good; only these are reported. Without it, every CLI's default (#6501). */
  agentInventory: z.array(z.string()).optional(),
  agentReset: z.boolean().optional(),
  /** Mexerica (MEP-3002): this computer takes back a Vault item opened for a turn. */
  vaultOpenings: z.boolean().optional(),
  instances: z
    .array(localAgentInstanceStatusSchema)
    .max(100)
    .refine(
      (instances) =>
        new Set(instances.map((instance) => instance.instanceId)).size === instances.length,
      'Duplicate agent instance id',
    )
    .optional(),
  localAttachments: z.boolean().optional(),
  fileImport: z.boolean().optional(),
  /** Mexerica (MEP-1353): this computer carries a conversation's own files when it moves. */
  conversationFiles: z.boolean().optional(),
  /** Mexerica (MEP-1018): this computer says whether a folder exists there, before a move. */
  folderCheck: z.boolean().optional(),
  /** This computer counts what a project folder has not sent to GitHub, before a move. */
  unsentCheck: z.boolean().optional(),
  /** The same count over everything one of its agents has, before the computer is deleted. */
  unsentInAgentCheck: z.boolean().optional(),
  botStorageDevice: z.boolean().optional(),
  botStorageDocuments: z.boolean().optional(),
  /** Mexerica (MEP-825): this computer keeps the records its owner's Bots save. */
  botDataDevice: z.boolean().optional(),
  /** This computer opens sealed private-room packets for its owner's bot (MEP-396). */
  privateRoomHost: z.boolean().optional(),
  secureFileRead: z.boolean().optional(),
  whatsappBridge: z.boolean().optional(),
  secureFileWrite: z.boolean().optional(),
  /** Mexerica: the AIs whose own web search asks the server before it goes out. */
  webSearchAsks: z.array(z.string().max(50)).max(50).optional().catch(undefined),
  /** Mexerica: its own agents that can answer through IA do Mexerica with the turn's permission. */
  mexericaAiAgents: z.array(z.string().max(50)).max(50).optional().catch(undefined),
  localExec: z.boolean().optional(),
  localUpload: z.boolean().optional(),
  localDownload: z.boolean().optional(),
  localMetrics: z.boolean().optional(),
  localTerminal: z.boolean().optional(),
  localCua: z.boolean().optional(),
  /** Mexerica (MEP-712): this computer enforces Computer Use's allowed apps and blocked apps itself. */
  localCuaGuard: z.boolean().optional(),
  chromeProfileV1: z.boolean().optional(),
  macPidInputV1: z.boolean().optional(),
  /** This computer's Desktop drives its workspace browser tabs for `local_browser`. */
  localBrowser: z.boolean().optional(),
  /** This computer's Desktop streams a dock browser tab to its owner's phone. */
  localBrowserView: z.boolean().optional(),
  managedBrowser: z
    .enum(['available', 'missing', 'unsafe', 'disabled'])
    .optional()
    .catch(undefined),
  /** This computer's Desktop draws HTML screens as PNGs. */
  screenRender: z.boolean().optional(),
  /** Mexerica (MEP-2839): its app finds a project's folder for the project's own Bot, by message. */
  projectBotFolder: z.boolean().optional(),
  /** This computer opens a conversation's desktop on request (`method: 'desktop'`), or its own screen (#5321), and serves it over WebRTC (`webrtc`, #7476). */
  desktopOpen: z.boolean().optional(),
  ownScreen: z.boolean().optional(),
  webrtc: z.boolean().optional(),
  /** The `nuphos` CLI running this host; a Box updates by installing a newer one. */
  cliVersion: z.string().max(50).optional(),
  cliUpdate: z
    .object({
      mode: z.literal('manual'),
      version: z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/u),
    })
    .strict()
    .optional()
    .catch(undefined),
  /** The Nuphos Desktop running this host, and an update it found: downloading, or staged for
   *  the restart its owner may ask for from another computer (`method: 'update'`). Never fatal. */
  app: z
    .object({
      version: z.string().max(50),
      update: z.object({ version: z.string().max(50), ready: z.boolean() }).optional(),
    })
    .optional()
    .catch(undefined),
  agentUpdate: agentUpdateSchema,
  /** Whether this computer installs updates by itself when idle; `method: 'autoInstall'` sets it. */
  autoInstall: z.boolean().optional().catch(undefined),
  /** Whether this computer reclaims memory under pressure; `method: 'memoryProtection'` sets it. */
  memoryProtection: z
    .object({ enabled: z.boolean(), stopDocker: z.boolean() })
    .optional()
    .catch(undefined),
  /** Mexerica (MEP-997): above this share of RAM the machine starts no new session. */
  memoryLimit: memoryLimitSchema.optional().catch(undefined),
  /** Standing access an agent may use without asking (MEP-393); the computer keeps these switches. */
  skyberga: z.literal(true).optional().catch(undefined),
  computerAccess: z
    .object({
      screen: z.boolean().optional(),
      apps: z.boolean().optional(),
      terminal: z.boolean().optional(),
    })
    .optional()
    .catch(undefined),
  /** Mexerica (MEP-1077): each kind's cut mark, which a person's stop changes; calls carry it. */
  stopMarks: z
    .object({
      screen: z.string().min(1).max(64).optional(),
      apps: z.string().min(1).max(64).optional(),
      terminal: z.string().min(1).max(64).optional(),
    })
    .optional()
    // Malformed marks read as none confirmed, never as an app from before them.
    .catch({}),
  /** Mexerica (MEP-1077): the person paused computer use there; only that computer resumes it. */
  computerPaused: z.boolean().optional().catch(undefined),
  /** Mexerica (MEP-1241): how free the owner's own Bots are there; absent keeps the old mode. */
  computerPreferences: z
    .object({ avoidBrowsers: z.boolean(), askEachApp: z.boolean(), phoneResume: z.boolean() })
    .optional()
    .catch(undefined),
  /** Desktops this computer runs for conversations (a Box: its one X display; a Mac: its screen, :0), once per session using it. */
  desktops: z
    .array(
      z.object({
        display: z.number().int().min(0),
        sessionId: z.string().min(1).max(128),
      }),
    )
    .max(64)
    .optional(),
  agents: z.object({
    'claude-code': localAgentStatusSchema.optional(),
    codex: localAgentStatusSchema.optional(),
    grok: localAgentStatusSchema.optional(),
    antigravity: localAgentStatusSchema.optional(),
    opencode: localAgentStatusSchema.optional(),
    dsh: localAgentStatusSchema.optional(),
    hermes: localAgentStatusSchema.optional(),
    pi: localAgentStatusSchema.optional(),
    cursor: localAgentStatusSchema.optional(),
    codebuddy: localAgentStatusSchema.optional(),
    minimax: localAgentStatusSchema.optional(),
    custom: localAgentStatusSchema.optional(),
  }),
  backendUrl: z.string().url().max(500).optional(),
})

export type LocalRuntimeStatus = z.infer<typeof localRuntimeStatusSchema>

const streamIdSchema = z.string().min(1).max(64)
// One ACP frame; openab caps a session/update well below this.
const maxPayload = 8 * 1024 * 1024
const bytes = z.instanceof(Buffer).refine((data) => data.length <= maxPayload)
const payload = z.string().max(maxPayload).or(bytes)
/** Desktop → backend over the tunnel WebSocket. */

export const desktopFrameSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('status'), status: localRuntimeStatusSchema }),
  z.object({ t: z.literal('metrics'), metrics: boxMetricsSchema }),
  z.object({ t: z.literal('opened'), s: streamIdSchema }),
  z.object({ t: z.literal('data'), s: streamIdSchema, d: payload }),
  z.object({
    t: z.literal('close'),
    s: streamIdSchema,
    code: z.number().int().optional(),
    reason: z.string().max(500).optional(),
  }),
  z.object({ t: z.literal('pong') }),
  // Why the computer gave up its previous tunnel, sent once the new one is open.
  z.object({
    t: z.literal('dropped'),
    reason: z.enum(['idle', 'error', 'closed', 'reconnect']),
    code: z.number().int().optional(),
    silentMs: z.number().int().nonnegative(),
  }),
])

/** Backend → desktop over the tunnel WebSocket. */
export type BackendFrame =
  | {
      t: 'open'
      s: string
      purpose: TunnelPurpose
      provider?: LocalAgentProvider
      instanceId?: string
      internalExec?: true
      /** The computer may send this stream's bytes in binary frames (`parseFrame`); an older one ignores it. */
      binary?: true
    }
  | { t: 'data'; s: string; d: string }
  | { t: 'close'; s: string; reason?: string }
  /** `every`: the heartbeat in ms, from which the computer derives its own idle timeout. */
  /** `pi`: whether this computer has the Pi its app carries (mexerica/engine/pi-switch.ts). */
  | { t: 'ping'; every: number; pi: boolean }
  | { t: 'metrics'; leaseMs: number }

/** Any replica → the replica holding the device's tunnel. */
export type HolderMessage =
  | {
      t: 'open'
      s: string
      conn: string
      teamId: string
      /** Who opened the stream; the tunnel's owner only routes it. */
      actorId: string
      purpose: TunnelPurpose
      internalExec?: true
      provider?: LocalAgentProvider
      instanceId?: string
    }
  /** `conn` names the tunnel the stream opened on; a replica from before it was added sends none. */
  | { t: 'data'; s: string; d: string; conn?: string }
  | { t: 'close'; s: string }
  | { t: 'supersede'; conn: string; previous?: string }
  | { t: 'revoke' }
  /** A session or token of the owner ended: check this tunnel's sign-in again. */
  | { t: 'recheck' }
  | { t: 'suspend' }
  /**
   * Close what one person opened, of every team or only `teamId`'s; the tunnel and everyone else's
   * streams stay. `keepChats` also leaves the connection their conversations share.
   */
  | { t: 'revoke-actor'; actorId: string; teamId?: string; ackId?: string; keepChats?: boolean }
  /** Close every stream this team has open on the computer; the holder confirms what remains. */
  | { t: 'revoke-team'; teamId: string; ackId: string }
  /** The holder's own echo, proving its subscription still delivers. */
  | { t: 'ping'; conn: string }
  | { t: 'metrics'; conn: string; leaseMs: number }

export function holderChannel(userId: string, deviceId: string): string {
  return `agent:device:runtime:holder:${userId}:${deviceId}`
}
export function streamChannel(streamId: string): string {
  return `agent:device:runtime:stream:${streamId}`
}
export function revokeAckChannel(ackId: string): string {
  return `agent:device:runtime:revoke-ack:${ackId}`
}
export type RevokeAck = { ackId: string; closed: number; remaining: number }

export function parseJson<T>(raw: string): T | undefined {
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}
/** An added agent by its instance id, or a Box's default agent by its provider. */
export type RemovableAgent = { instanceId: string } | { provider: LocalAgentProvider }
