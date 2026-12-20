// The screen's one channel to the copies of each round (MEP-1305), answered only for the app's
// own window.
import { TURN_UNDO_ENABLED } from '../../../shared/mexerica/turn-undo.ts'
import { CHECKPOINTS_CHANNEL } from '../../../shared/mexerica/turn-undo-screen.ts'
import { appWindow } from '../app-window.ts'

import { turnCheckpoints } from './electron.ts'

import type { CheckpointsRequest } from '../../../shared/mexerica/turn-undo-screen.ts'
import type { IpcMainInvokeEvent } from 'electron'

export const checkpointChannels = TURN_UNDO_ENABLED
  ? {
      [CHECKPOINTS_CHANNEL]: (event: IpcMainInvokeEvent, request: CheckpointsRequest) =>
        appWindow(event) ? turnCheckpoints.request(request) : Promise.resolve(null),
    }
  : {}
