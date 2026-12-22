import type { DeviceAppGrant, DeviceAppOffer, ThisMac } from './contract.ts'

export function hasNoAppAccess(grants: DeviceAppGrant[], deviceId: string, botId: string) {
  return !grants.some((grant) => grant.botId === botId && grant.deviceId === deviceId)
}

export function hasAppStatus(offer: DeviceAppOffer, mac: ThisMac) {
  return mac.apps[offer.app] !== undefined
}

export function compatibleLocalApps(offers: DeviceAppOffer[], mac: ThisMac) {
  return offers.filter((offer) => hasAppStatus(offer, mac) && mac.apps[offer.app] !== 'unsupported')
}
