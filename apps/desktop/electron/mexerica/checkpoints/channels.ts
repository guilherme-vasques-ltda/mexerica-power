import { CHECKPOINTS_CHANNEL } from '../../../shared/mexerica/turn-undo-screen.ts'
import { TURN_UNDO_ENABLED } from '../../../shared/mexerica/turn-undo.ts'
import { callJson } from '../../agent/http.ts'
// The screen's one channel to the copies of each round (MEP-1305), answered only for the app's
// own window.
import { appWindow } from '../app-window.ts'

import { turnCheckpoints } from './electron.ts'

import type { CheckpointsRequest } from '../../../shared/mexerica/turn-undo-screen.ts'
import type { IpcMainInvokeEvent } from 'electron'

export const checkpointChannels = TURN_UNDO_ENABLED
  ? {
      [CHECKPOINTS_CHANNEL]: (event: IpcMainInvokeEvent, request: CheckpointsRequest) =>
        appWindow(event) ? handle(request) : Promise.resolve(null),
    }
  : {}

async function handle(request: CheckpointsRequest) {
  if (
    (request?.kind === 'preview' || request?.kind === 'restore' || request?.kind === 'copy') &&
    request.remote
  ) {
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(request.sessionId)) return null
    const { teamId, runtimeId } = request.remote
    const input =
      request.kind === 'preview'
        ? { action: 'historyPreview' }
        : {
            action: request.kind === 'copy' ? 'historyCopy' : 'historyRestore',
            ticket: request.ticket,
            rels: request.rels,
          }

    return callJson(
      'POST',
      `/agent/conversations/${request.sessionId}/file-history`,
      { teamId, runtimeId, ...input },
      35000,
    )
  }

  return turnCheckpoints.request(request)
}
