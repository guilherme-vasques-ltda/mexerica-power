// What the Box tools' handlers share: who calls, what they reach the providers through, and
// update_box's input.
import type { BoxToolAction } from './actions'
import type { BoxCard } from './approval'
import type { CloudMachineLifecycleDeps } from './lifecycle'
import type { DeviceAccessLevel } from '@/lib/agent/devices/box-access'
import type { BoxSize } from '@/lib/agent/devices/box-instabox-account'
import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'
import type { BoxSpend } from '@/mexerica/box-accounts/limit'
import type { BoxAccountView } from '@/mexerica/box-accounts/view'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ConnectionOptions } from '@insforge/instabox-sdk'

export type BoxToolCtx = Pick<
  PreviewToolContext,
  'userId' | 'teamId' | 'sessionId' | 'conversationOwnerUserId' | 'turnOrigin' | 'turnHuman'
>

export type BoxToolDeps = {
  lifecycle: CloudMachineLifecycleDeps
  issueDriverToken?: (userId: string, machineId: string, label: string) => Promise<string>
  waitForJoinPoll?: () => Promise<void>
  access: (ctx: BoxToolCtx, deviceId: string, level: DeviceAccessLevel) => Promise<AgentDevice>
  instaboxConnection: (box: AgentDeviceBox) => Promise<ConnectionOptions>
  instaboxSize: (vcpus: number, box: AgentDeviceBox) => Promise<BoxSize>
  /**
   * Whether what the action orders or grows stays within the team's account with the provider
   * (E0b); false over the limit or with no account, so the person is asked on the card instead.
   */
  withinAccountLimit: (
    ctx: BoxToolCtx,
    provider: string,
    action: string,
    spend?: BoxSpend,
  ) => Promise<boolean>
  /** After a yes on the card, what the action ordered or grew still counts on the account. */
  countAccountUse: (
    ctx: BoxToolCtx,
    provider: string,
    action: string,
    spend?: BoxSpend,
  ) => Promise<void>
  /** The team's accounts with a provider, as the Bot may see them: never their key. */
  boxAccounts: (teamId: string, provider: string) => Promise<BoxAccountView[]>
  card: BoxCard
  /** The caller's role in the team; only an administrator orders a machine. */
  role: (userId: string, teamId: string) => Promise<string | null>
  now: () => Date
}

export type UpdateBoxInput = {
  deviceId: string
  action: BoxToolAction
  provider?: string
  snapshotId?: string
  name?: string
  vcpus?: number
  size?: string
  hours?: number
  port?: number
}

/** Asks what the action needs (the card, the account limit) right before the Box changes. */
export type BoxConfirm = (request: {
  deviceId: string
  box: string
  snapshot?: string
  detail?: string
  spend?: BoxSpend
}) => Promise<void>
