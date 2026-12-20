import { ipcRenderer } from 'electron'

import { CHECKPOINTS_CHANNEL } from '../../shared/mexerica/turn-undo-screen.ts'

import type { CheckpointsWindowApi } from '../../shared/mexerica/turn-undo-screen.ts'

export const checkpointsPreloadApi: CheckpointsWindowApi = {
  mexericaCheckpoints: (request) => ipcRenderer.invoke(CHECKPOINTS_CHANNEL, request),
}
