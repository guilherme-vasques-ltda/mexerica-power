import { stillCurrent } from '../account-request.ts'
import { agentAccount } from '../agent/http.ts'
import { engineCatalog } from '../main/local-runtime/index.ts'
import { offeredModels } from '../main/mexerica/ai-gateway-config.ts'
import { modelListEnabled } from '../main/mexerica/engine/activation.ts'
import { unavailable } from '../main/mexerica/engine/bindings.ts'

import { engineWindow } from './app-window.ts'
import { capable } from './engine-capabilities.ts'

import type { ModelMenuAction } from '../main/mexerica/engine/catalog-models.ts'
import type { IpcMainInvokeEvent } from 'electron'

export async function engineModels(event: IpcMainInvokeEvent, id: string, action: ModelMenuAction) {
  if (!engineWindow(event) || typeof id !== 'string' || !/^engine-[a-f0-9-]{36}$/u.test(id))
    throw unavailable()
  const account = await agentAccount()

  if (!engineCatalog || !(await capable(account)) || !modelListEnabled(account.signal))
    throw unavailable()
  const result = await engineCatalog.models({
    id,
    action,
    signal: account.signal,
    managedModels: () => offeredModels(account),
  })

  stillCurrent(account)

  return result
}
