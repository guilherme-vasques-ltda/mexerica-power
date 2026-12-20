// What the Box tools' handlers share: who calls, what they reach the providers through, and
// update_box's input.
import type { BoxToolAction } from './actions'
import type { BoxCard } from './approval'
import type { CloudMachineLifecycleDeps } from './lifecycle'
import type { DeviceAccessLevel } from '@/lib/agent/devices/box-access'
import type { BoxSize } from '@/lib/agent/devices/box-instabox-account'
import type { AgentDevice, AgentDeviceBox } from '@/lib/agent/devices/store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ConnectionOptions } from '@insforge/instabox-sdk'

export type BoxToolCtx = Pick<
  PreviewToolContext,
  'userId' | 'teamId' | 'sessionId' | 'conversationOwnerUserId' | 'turnOrigin' | 'turnHuman'
>

export type BoxToolDeps = {
  lifecycle: CloudMachineLifecycleDeps
  access: (ctx: BoxToolCtx, deviceId: string, level: DeviceAccessLevel) => Promise<AgentDevice>
  instaboxConnection: (box: AgentDeviceBox) => Promise<ConnectionOptions>
  instaboxSize: (vcpus: number, box: AgentDeviceBox) => Promise<BoxSize>
  /**
   * Refuses what would take the team's account with the provider over its limit (E0b); false
   * when no limit applies yet, so the person is asked on the card instead.
   */
  withinAccountLimit: (ctx: BoxToolCtx, provider: string, action: string) => Promise<boolean>
  card: BoxCard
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
}) => Promise<void>
