// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { LocalAgentProvider } from '@/lib/agent/devices/local-runtime/protocol'
import type { LocalShareLevel } from '@/lib/agent/devices/local-share-types'
import type { AgentDeviceBox } from '@/lib/agent/devices/store'
import type { EngineSummary } from '@/mexerica/engine/report'
import type { MexericaAiSignIn } from '@/mexerica/pi-mexerica-ai'

export type LocalRuntimeSummary = MexericaAiSignIn & {
  engine?: EngineSummary
  /** Who owns the computer; its address names the transport owner, which a handover keeps. */
  ownerUserId: string
  /** The Pi the app carries, in a team that does not have it: it takes no new message. */
  modelOff?: true
  deviceId: string
  deviceLabel: string
  /** The agent's own name; absent while it has its provider's. */
  agentLabel?: string
  instanceId?: string
  /** The team member who added this agent through Nuphos; absent for older and default agents. */
  addedBy?: { userId: string; at: string }
  /** Whether the computer reports this agent right now. */
  online: boolean
  /** Connected computer reporting its inventory without this agent. */
  agentUnavailable?: boolean
  /** Why the CLI is unusable, as reported by its existing probe. */
  probeError?: string
  /** Provider usage the computer reported, raw; normalized in runtime-quota. */
  usage?: unknown
  /** When that computer read the usage above. */
  usageAt?: string
  /** Which account's quota the agent spends, hashed by that computer; see runtime-quota-shape. */
  accountKey?: string
  /** Present when the computer is a Box Nuphos made, rather than someone's own machine. */
  box?: Pick<AgentDeviceBox, 'provider'>
  /** Present when it is a teammate's own computer they share with the viewer; see local-share. */
  shared?: { level: Exclude<LocalShareLevel, 'off'> }
  /** The computer opens its desktop on request (runtime-desktop). */
  desktopOpen?: true
}

export type LocalRuntimeInstance = {
  id: string
  provider: LocalAgentProvider
  label: string
  status: 'active'
  kind: 'local'
  createdAt: string
  local: LocalRuntimeSummary
}
