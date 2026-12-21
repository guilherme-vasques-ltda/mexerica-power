import type { AgentDevice } from '../../api/device-types.ts'
import type { DeviceAppGrant, DeviceAppOffer, ThisMac } from './contract.ts'

type InventoryDevice = Pick<
  AgentDevice,
  'deviceId' | 'ownerUserId' | 'access' | 'box' | 'label' | 'online'
>

export function otherComputers(devices: InventoryDevice[], userId: string, localId: string) {
  return devices
    .filter(
      (device) =>
        device.deviceId !== localId &&
        device.ownerUserId === userId &&
        device.access === 'owner' &&
        !device.box,
    )
    .map(({ deviceId, label, online }) => ({ deviceId, label, online }))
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
