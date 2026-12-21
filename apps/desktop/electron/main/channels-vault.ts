// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as vault from '../vault/vault'
import { vaultApproval } from '../mexerica/vault-approval'
import { vaultConfirmGate } from '../mexerica/vault-confirm-live'

const approval = vaultApproval()

type Sender = { sender: { id: number } }

export const vaultChannels = {
  'vault:status': () => vault.status(),
  'vault:enroll': () => vault.enroll(),
  'vault:approve': (_e: unknown, deviceId: string, fingerprint: string) =>
    approval.approveDevice(deviceId, fingerprint),
  'vault:addComputer': (_e: unknown, deviceId: string, teamId: string) =>
    vault.addComputer(deviceId, teamId),
  'vault:removeDevice': (_e: unknown, deviceId: string) => approval.removeDevice(deviceId),
  'vault:items': () => vault.items(),
  'vault:get': async (e: Sender, name: string) => {
    await vaultConfirmGate.beforeShow(e.sender.id, vault.checkName(name))

    return vault.getItem(name)
  },
  'vault:set': (
    _e: unknown,
    name: string,
    value: string,
    deviceIds: string[],
    updatedAt: string | null,
  ) => vault.setItem(name, value, deviceIds, updatedAt),
  'vault:share': async (e: Sender, name: string, deviceIds: string[], updatedAt: string) => {
    await vaultConfirmGate.beforeShare(e.sender.id, vault.checkName(name), deviceIds, updatedAt)

    return vault.shareItem(name, deviceIds, updatedAt)
  },
  'vault:delete': (_e: unknown, name: string) => vault.deleteItem(name),
}
