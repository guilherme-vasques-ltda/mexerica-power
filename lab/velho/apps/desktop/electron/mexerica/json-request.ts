import { callJson } from '../agent/http.ts'

/** The signed-in request the Mexerica clients take, sent by the main process. */
export const request = (method: string, path: string, body?: unknown): Promise<unknown> =>
  callJson(method, path, body)
