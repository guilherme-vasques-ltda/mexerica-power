// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as vault from '../vault/vault'
import { vaultApproval } from '../mexerica/vault-approval'

const approval = vaultApproval()

export const vaultChannels = {
  'vault:status': () => vault.status(),
  'vault:enroll': () => vault.enroll(),
  'vault:approve': (_e: unknown, deviceId: string, fingerprint: string) =>
    approval.approveDevice(deviceId, fingerprint),
  'vault:addComputer': (_e: unknown, deviceId: string, teamId: string) =>
    vault.addComputer(deviceId, teamId),
  'vault:removeDevice': (_e: unknown, deviceId: string) => approval.removeDevice(deviceId),
  'vault:items': () => vault.items(),
  'vault:get': (_e: unknown, name: string) => vault.getItem(name),
  'vault:set': (
    _e: unknown,
    name: string,
    value: string,
    deviceIds: string[],
    updatedAt: string | null,
  ) => vault.setItem(name, value, deviceIds, updatedAt),
  'vault:share': (_e: unknown, name: string, deviceIds: string[], updatedAt: string) =>
    vault.shareItem(name, deviceIds, updatedAt),
  'vault:delete': (_e: unknown, name: string) => vault.deleteItem(name),
}
