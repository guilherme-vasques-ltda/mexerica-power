import { availableRemoteEngine } from '../../src/mexerica/engine/vps.ts'
import { stillCurrent } from '../account-request.ts'
import { listRuntimeInstances } from '../atlas/runtime-instances.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'

import type { SignedIn } from '../account-request.ts'

export async function confirmedVps(account: SignedIn, team: string, id: string, model?: string) {
  const row = (await listRuntimeInstances(team)).find((item) => item.id === id)

  stillCurrent(account)
  if (!row || !availableRemoteEngine(row, account.userId) || row.local?.engine?.model !== model)
    throw unavailable()

  return row
}
