import type { DeviceAppGrant, DeviceAppOffer, PersonalComputer, ThisMac } from './contract.ts'

export function otherComputers(devices: PersonalComputer[], localIds: readonly string[]) {
  return devices.filter(({ deviceId }) => !localIds.includes(deviceId))
}

export function hasNoAppAccess(grants: DeviceAppGrant[], deviceId: string, botId: string) {
  return !grants.some((grant) => grant.botId === botId && grant.deviceId === deviceId)
}

export function hasAppStatus(offer: DeviceAppOffer, mac: ThisMac) {
  return mac.apps[offer.app] !== undefined
}

export function compatibleLocalApps(offers: DeviceAppOffer[], mac: ThisMac) {
  return offers.filter((offer) => hasAppStatus(offer, mac) && mac.apps[offer.app] !== 'unsupported')
}
