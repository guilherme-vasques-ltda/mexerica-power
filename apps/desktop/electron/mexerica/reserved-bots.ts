import {
  createOIncognito,
  previewOIncognito,
  readReserved,
  readReservedArchived,
  readReservedOffer,
  setReserved,
} from '../../src/mexerica/reserved-bots/client.ts'
import { callJson } from '../agent/http.ts'

import type { ReservedRequest } from '../../src/mexerica/reserved-bots/client.ts'

const request: ReservedRequest = (method, path, body) => callJson(method, path, body)

/** The reserved Bots IPC channels, spread into the app's (main-channels.ts). */
export const reservedBotChannels = {
  'mexerica:reservedOffer': () => readReservedOffer(request),
  'mexerica:reservedRead': (_e: unknown, teamId: string, botId: string) =>
    readReserved(request, teamId, botId),
  'mexerica:reservedSet': (_e: unknown, teamId: string, botId: string, release: boolean) =>
    setReserved(
      request,
      teamId,
      botId,
      release ? { reserved: false, confirmRelease: true } : { reserved: true },
    ),
  'mexerica:reservedArchived': (_e: unknown, teamId: string) =>
    readReservedArchived(request, teamId),
  'mexerica:oincognitoPreview': (_e: unknown, teamId: string, locale: string) =>
    previewOIncognito(request, teamId, locale),
  'mexerica:oincognitoCreate': (_e: unknown, teamId: string, locale: string) =>
    createOIncognito(request, teamId, locale),
}
