import { runPages } from '../../shared/mexerica/pages.ts'
import { agentAccount, callJson } from '../agent/http.ts'

import type { PagesOp } from '../../shared/mexerica/pages.ts'

/** A page weighs up to 2 MB and goes on from the server to the web. */
const TIMEOUT_MS = 90_000

export const pagesChannels = {
  'mexerica:pages': async (_e: unknown, op: PagesOp) => {
    const account = await agentAccount()

    return runPages(
      (method, path, body) => callJson(method, path, body, TIMEOUT_MS, account),
      account.api,
      op,
    )
  },
}
