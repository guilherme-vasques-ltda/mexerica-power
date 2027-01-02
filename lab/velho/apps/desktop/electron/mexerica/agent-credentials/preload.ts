import { ipcRenderer } from 'electron'

import type { CredentialInput } from '../../../shared/mexerica/agent-credentials'

export const agentCredentialsPreloadApi = {
  mexericaAgentCredentialsList: () => ipcRenderer.invoke('mexerica:agentCredentialsList'),
  mexericaAgentCredentialsSave: (input: CredentialInput) =>
    ipcRenderer.invoke('mexerica:agentCredentialsSave', input),
  mexericaAgentCredentialsSetActive: (name: string, active: boolean) =>
    ipcRenderer.invoke('mexerica:agentCredentialsSetActive', name, active),
  mexericaAgentCredentialsRemove: (name: string) =>
    ipcRenderer.invoke('mexerica:agentCredentialsRemove', name),
}
