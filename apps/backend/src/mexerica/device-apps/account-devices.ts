// The person's own devices for the read-only list in Device apps (MEP-1615): the computers they
// signed in, the iPhones that answer device apps and the Android phones signed in as them. An
// iPhone says what it runs; a device the server never lets a Bot reach connects nothing; what a
// Mac can do is not known here, so it is left out rather than guessed from its system. Nothing
// here gives access, and no token, secret or place leaves the server.
import { isDevicePresent } from '@/lib/agent/devices/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { userSessions } from '@/lib/identity/sessions'

import { deviceAppPlatform } from './devices'
import { credentialState } from './installations'

import type { DeviceAppInstallation } from './installations'
import type { DeviceAppId, DeviceAppOffer } from './types'
import type { AgentDevice } from '@/lib/agent/devices/store'

export type AccountDevice = {
  deviceId: string
  /** The name the device registered with; an Android phone has none. */
  label?: string
  platform: 'macos' | 'windows' | 'linux' | 'ios' | 'android'
  /** What the system calls the machine, such as "MacBook Pro", when it said. */
  model?: string
  /** Known for computers only. */
  online?: boolean
  /** The device this request came from, when the server can tell. */
  current?: true
  /** The apps a Bot could be allowed to use there: empty for none, absent when not verified. */
  apps?: DeviceAppId[]
}

const COMPUTERS = { darwin: 'macos', win32: 'windows', linux: 'linux' } as const

type ComputerRow = Pick<AgentDevice, 'deviceId' | 'label' | 'credentialHash' | 'model'> & {
  platform: keyof typeof COMPUTERS
}

const MAX_ANDROID_PHONES = 50

async function computers(userId: string): Promise<AccountDevice[]> {
  const rows = await agentDevices()
    .find<ComputerRow>(
      {
        userId,
        box: { $exists: false },
        platform: { $in: Object.keys(COMPUTERS) },
      },
      { projection: { _id: 0, deviceId: 1, label: 1, platform: 1, credentialHash: 1, model: 1 } },
    )
    .toArray()

  return Promise.all(
    rows.map(async (row) => ({
      deviceId: row.deviceId,
      label: row.label,
      platform: COMPUTERS[row.platform],
      ...(row.model ? { model: row.model } : {}),
      online: await isDevicePresent(userId, row.deviceId),
      ...(deviceAppPlatform(row) ? {} : { apps: [] }),
    })),
  )
}

/** The apps an iPhone said it runs, besides telling its status; the location only when sealed. */
export function iphoneApps(
  install: Pick<DeviceAppInstallation, 'operations' | 'sealsLocation'>,
  ready: readonly DeviceAppOffer[],
): DeviceAppId[] {
  return ready
    .filter(
      ({ app, platforms }) =>
        platforms.includes('ios') &&
        install.operations.some((op) => op.startsWith(`${app}.`) && op !== `${app}.status`) &&
        (app !== 'location' || install.sealsLocation === true),
    )
    .map(({ app }) => app)
}

async function androidPhones(
  userId: string,
  sessionId: string,
  now: Date,
): Promise<AccountDevice[]> {
  const rows = await userSessions()
    .find(
      { userId, client: /^nuphos-android\//, expiresAt: { $gt: now } },
      { projection: { _id: 1 } },
    )
    .sort({ lastUsedAt: -1 })
    .limit(MAX_ANDROID_PHONES)
    .toArray()

  // The id only tells the rows of one answer apart: the session's own id stays here.
  return rows.map(({ _id }, index) => ({
    deviceId: `android_${String(index + 1)}`,
    platform: 'android',
    ...(_id.toHexString() === sessionId ? { current: true as const } : {}),
    apps: [],
  }))
}

export async function listAccountDevices(
  { userId, sessionId }: { userId: string; sessionId: string },
  deps: {
    ready: readonly DeviceAppOffer[]
    installations: (userId: string) => Promise<DeviceAppInstallation[]>
    now: Date
  },
): Promise<AccountDevice[]> {
  const [own, installs, androids] = await Promise.all([
    computers(userId),
    deps.installations(userId),
    androidPhones(userId, sessionId, deps.now),
  ])
  const iphones = installs
    .filter((i) => i.userId === userId && credentialState(i, deps.now) !== 'expired')
    .map((install) => ({
      deviceId: install._id,
      label: install.label,
      platform: install.platform,
      apps: iphoneApps(install, deps.ready),
    }))

  return [...own, ...iphones, ...androids]
}
