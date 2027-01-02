// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LocalAgentProvider } from './agent-cli.ts'
import type { AgentUpdateStatus } from './agent-update-request.ts'
import type { AppUpdateStatus } from './app-update-request.ts'
import type { LocalModelCatalog } from './model-probe.ts'

export type TunnelPurpose = 'transport' | 'control'
/** What a backend stream may ask this computer for: an agent, one of its local tools, or its agent inventory. */
export type StreamPurpose =
  | TunnelPurpose
  | 'exec'
  | 'upload'
  | 'download'
  | 'file'
  | 'attachments'
  | 'terminal'
  | 'cua'
  | 'browser'
  | 'browserView'
  | 'managedBrowser'
  | 'vnc'
  | 'instances'
  | 'deviceApps'
  | 'storage'
  | 'botData'
  | 'private'
  | 'whatsapp'
  | 'render'

export type OpenFrame = {
  t: 'open'
  s: string
  purpose: StreamPurpose
  provider?: LocalAgentProvider
  instanceId?: string
  internalExec?: true
  /** The backend takes this stream's bytes in binary frames; an older one never says so. */
  binary?: boolean
}

export type BackendFrame =
  | OpenFrame
  | { t: 'data'; s: string; d: string }
  | { t: 'close'; s: string; reason?: string }
  /** `every`: how often the backend pings. `pi`: whether this computer has the Pi its app carries.
   *  Older backends leave them out. */
  | { t: 'ping'; every?: number; pi?: boolean }

/** Why this computer gave up its last tunnel; the backend never sees that close itself. */
export type TunnelDrop = {
  reason: 'idle' | 'closed'
  code: number | undefined
  /** Time since the last frame from the backend. */
  silentMs: number
}

export function parseFrame(raw: unknown): BackendFrame | null {
  if (typeof raw !== 'string') return null
  try {
    const frame = JSON.parse(raw) as BackendFrame

    return typeof frame === 'object' && typeof frame.t === 'string' ? frame : null
  } catch {
    return null
  }
}

/** A stream's bytes as one binary frame: a byte with the stream id's length, the id, then the bytes. */
export function binaryFrame(s: string, bytes: Buffer): Buffer {
  return Buffer.concat([Buffer.from([s.length]), Buffer.from(s, 'latin1'), bytes])
}

/** Lists only the agents running right now; the owner sees exactly these. */
export type LocalRuntimeTunnelStatus = {
  localCua?: boolean
  managedBrowser?: 'available' | 'missing' | 'unsafe' | 'disabled'
  chromeProfileV1?: boolean
  macPidInputV1?: boolean
  /** This Desktop draws HTML screens as PNGs. */
  screenRender?: boolean
  /** Mexerica (MEP-2839): this app finds a project's folder for the project's own Bot. */
  projectBotFolder?: boolean
  mexericaEngine?: { vps?: boolean; profiles: { instanceId: string }[] }
  agents: Partial<
    Record<
      LocalAgentProvider,
      {
        cli: {
          installed: boolean
          loggedIn: boolean | null
          apiKey?: true
          /** It came with this app or CLI, and updates with it. */
          bundled?: true
          /** An added agent's CLI being installed, or why that failed. */
          installing?: true
          installError?: string
          /** Mexerica (MEP-2914): Hermes getting its dependencies, or having failed to. */
          preparation?: 'running' | 'failed'
          probeError?: string
        }
        usage?: unknown
        usageAt?: string
        /** Which account's quota it spends, hashed on that computer. */
        accountKey?: string
        /** It answers through the service of who makes it, and not through another provider. */
        makersService?: true
        version?: string
        models?: LocalModelCatalog
      }
    >
  >
  instances?: ({
    instanceId: string
    provider: LocalAgentProvider
    label: string
    /** Pending until its first sign-in; the backend lists only ready agents. */
    state?: 'pending' | 'ready'
    /** Signed in with a token shared through the Vault: listed only while it is reported. */
    vault?: true
  } & Partial<NonNullable<LocalRuntimeTunnelStatus['agents']['codex']>>)[]
  backendUrl?: string
  /** The computer's own agents it lists, running or not, each removable for good (#6501). */
  agentInventory?: LocalAgentProvider[]
  cliVersion?: string
  /** This Nuphos Desktop and the update it found; its owner restarts into it with `method: 'update'`. */
  app?: AppUpdateStatus
  /** Whether this computer installs updates by itself when idle; the card sets it with `method: 'autoInstall'`. */
  autoInstall?: boolean
  /** Present where one agent CLI updates with `method: 'agentUpdate'`: the one updating, or why the last failed. */
  agentUpdate?: AgentUpdateStatus
  /** Whether this computer reclaims memory under pressure; `method: 'memoryProtection'` sets it. */
  memoryProtection?: { enabled: boolean; stopDocker: boolean }
  /** Each access kind's cut mark; the server stamps a call with it, and an older mark never runs. */
  stopMarks?: Record<'screen' | 'apps' | 'terminal', string>
  /** The person paused computer use here; only this computer resumes it (MEP-1077). */
  computerPaused?: boolean
  /** Mexerica (MEP-1241): how free the owner's own Bots are here; set with `method: 'computerAccess'`. */
  computerPreferences?: { avoidBrowsers: boolean; askEachApp: boolean; phoneResume: boolean }
  desktops?: { sessionId: string; display: number }[]
  /** Opens a conversation's desktop on request (`method: 'desktop'`). */
  desktopOpen?: boolean
  /** It can serve a desktop as H.264 over WebRTC, besides the RFB bytes (#7476). */
  webrtc?: boolean
  /** What it opens is this computer's own screen, not a desktop per conversation (#5321). */
  ownScreen?: boolean
  /** This computer keeps bots' files under ~/.mexerica/storage (`mexerica/bot-storage-device.ts`). */
  botStorageDevice?: boolean
  /** It also keeps Drive documents there (MEP-427). */
  botStorageDocuments?: boolean
  /** This computer keeps the records its owner's Bots save (`mexerica/bot-data/device.ts`, MEP-825). */
  botDataDevice?: boolean
  /** This computer opens sealed private-room packets for its owner's bot (MEP-396). */
  privateRoomHost?: boolean
  /** This computer runs the WhatsApp bridge as its own program (`mexerica/whatsapp-bridge-stream.ts`, MEP-397). */
  whatsappBridge?: boolean
}
