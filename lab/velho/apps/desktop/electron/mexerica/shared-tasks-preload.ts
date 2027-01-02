import { ipcRenderer } from 'electron'

import type { TaskOperation, TaskResult, TaskScope } from '../../src/mexerica/shared-tasks/contract'

export const sharedTasksPreloadApi = {
  mexericaSharedTaskEpoch: (): Promise<number | null> =>
    ipcRenderer.invoke('shared-tasks:get-scope'),
  onMexericaSharedTaskScope: (listener: (epoch: number) => void) => {
    const handler = (_event: unknown, epoch: number) => listener(epoch)

    ipcRenderer.on('shared-tasks:scope', handler)

    return () => ipcRenderer.off('shared-tasks:scope', handler)
  },
  mexericaSharedTasks: (scope: TaskScope, op: TaskOperation): Promise<TaskResult> =>
    ipcRenderer.invoke('shared-tasks:request', scope, op),
}
