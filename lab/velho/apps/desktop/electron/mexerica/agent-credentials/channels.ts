import { atlasErrorInfo, buildAtlasError } from '../../atlas/error.ts'
import { agentCredentials } from '../../main/local-runtime/index.ts'
import { appWindow } from '../app-window.ts'

import type { IpcMainInvokeEvent } from 'electron'
import type { CredentialInput } from '../../../shared/mexerica/agent-credentials.ts'

const refused = (cause: unknown): never => {
  throw buildAtlasError(atlasErrorInfo(cause).message, 'agent_credential_not_saved')
}
const only = <T>(event: IpcMainInvokeEvent, run: () => Promise<T> | T) =>
  appWindow(event) ? Promise.resolve().then(run).catch(refused) : refused(new Error('Not allowed.'))

/** The app's way to change what is authorized: it writes, removes and lists metadata, never a value. */
export const agentCredentialChannels = {
  'mexerica:agentCredentialsList': (event: IpcMainInvokeEvent) =>
    only(event, () => agentCredentials.store.list()),
  'mexerica:agentCredentialsSave': (event: IpcMainInvokeEvent, input: CredentialInput) =>
    only(event, async () => {
      await agentCredentials.store.save(input)

      return agentCredentials.store.list()
    }),
  'mexerica:agentCredentialsSetActive': (
    event: IpcMainInvokeEvent,
    name: string,
    active: boolean,
  ) =>
    only(event, async () => {
      await agentCredentials.store.setActive(name, active)

      return agentCredentials.store.list()
    }),
  'mexerica:agentCredentialsRemove': (event: IpcMainInvokeEvent, name: string) =>
    only(event, async () => {
      await agentCredentials.store.remove(name)

      return agentCredentials.store.list()
    }),
}
