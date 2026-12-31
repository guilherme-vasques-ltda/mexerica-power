import { isIP } from 'node:net'

import { sealers } from '@/lib/byos/secrets'

import { agentMachines } from './store'

export async function machineAddress(machineId: string): Promise<string | null> {
  const machine = await agentMachines().findOne(
    { _id: machineId },
    { projection: { encryptedAddress: 1 } },
  )

  if (!machine?.encryptedAddress) return null

  try {
    const address = sealers.machineAddress.open(machine.encryptedAddress)

    return isIP(address) ? address : null
  } catch {
    return null
  }
}

export async function machinesWithAddresses(machineIds: string[]): Promise<Set<string>> {
  if (!machineIds.length) return new Set()
  const found = await agentMachines()
    .find(
      { _id: { $in: machineIds }, encryptedAddress: { $exists: true } },
      { projection: { _id: 1 } },
    )
    .toArray()

  return new Set(found.map(({ _id }) => _id))
}
