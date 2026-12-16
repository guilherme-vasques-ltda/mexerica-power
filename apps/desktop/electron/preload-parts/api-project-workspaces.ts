// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'

import type { WindowProjectWorkspacesApi } from '../../src/mexerica/project-workspaces/contract.ts'

export const projectWorkspaceApi: WindowProjectWorkspacesApi = {
  onProjectCommandsChanged: (listener) => {
    const handler = (_event: unknown, teamId: string) => listener(teamId)

    ipcRenderer.on('project-commands:event', handler)

    return () => {
      ipcRenderer.removeListener('project-commands:event', handler)
    }
  },
  projectWorkspace: (channel, teamId, input) => {
    if (!channel.startsWith('project-workspaces:') && !channel.startsWith('project-commands:'))
      return Promise.reject(new Error('Invalid project channel'))

    return ipcRenderer.invoke(channel, teamId, input)
  },
}
