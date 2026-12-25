import { friendlyComputerName } from '../computers/computer-name.ts'

import type { AccountDevice } from './contract.ts'

/** The computer the person is using, whose device id Desktop only knows on a supported Mac. */
export const HERE = 'here'

export type Computer = {
  /** `HERE` or the device id, to tell the choices apart. */
  key: string
  /** The device the grants name; none for a computer that hosts no app. */
  deviceId?: string
  name: string
  online?: boolean
  /** The name says the kind of machine, because the one it registered with is a technical name. */
  generic: boolean
  /** Known to host no device app, such as Windows or Linux. */
  noApps: boolean
}

const SYSTEMS: Record<string, string> = {
  macos: 'Mac',
  windows: 'Windows',
  linux: 'Linux',
  ios: 'iPhone',
  android: 'Android',
}

export const isPhone = ({ platform }: AccountDevice) => platform === 'ios' || platform === 'android'

/** The names Windows and the clouds make up for a machine. */
const MADE_UP = /^(?:(?:DESKTOP|LAPTOP|WIN)-[A-Z0-9]{7,}|ip(?:-\d+){4})$/u

/** An address or network name, which has a dot or colon and no space, or a made-up one. */
const isTechnicalName = (label: string) =>
  MADE_UP.test(label) || (!/\s/u.test(label) && /[.:]/u.test(label))

/** The name the person gave, as the Computers screen writes it, or what kind of machine it is when it only has a technical one. */
export function deviceName({ label, model, platform }: AccountDevice) {
  const given = label?.trim() ?? ''
  const generic = !given || isTechnicalName(given)

  return {
    generic,
    name: generic ? (model ?? SYSTEMS[platform ?? ''] ?? 'Computer') : friendlyComputerName(given),
  }
}

/** The person's other computers, with a number after a name that repeats, always the same one. */
export function otherComputerChoices(devices: readonly AccountDevice[]): Computer[] {
  const seen = new Map<string, number>()

  return devices
    .filter((device) => !isPhone(device))
    .sort((a, b) => (a.deviceId < b.deviceId ? -1 : 1))
    .map((device) => {
      const { name, generic } = deviceName(device)
      const count = (seen.get(name) ?? 0) + 1

      seen.set(name, count)

      return {
        key: device.deviceId,
        deviceId: device.deviceId,
        name: count > 1 ? `${name} ${count}` : name,
        generic,
        noApps: device.apps?.length === 0,
        ...(device.online === undefined ? {} : { online: device.online }),
      }
    })
}

/** The one picked, or the first that can have apps: this one, then any other. */
export function chosenComputer(computers: readonly Computer[], picked: string) {
  return (
    computers.find(({ key }) => key === picked) ??
    computers.find(({ noApps }) => !noApps) ??
    computers[0]
  )
}
