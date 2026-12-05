// A bot file's download as one account from start to finish (MEP-180): the ticket is asked, the
// bytes fetched and the file published as the account resolved when the download began. A
// sign-out or another account aborts it, and the partial file is removed instead of published.
import { createWriteStream } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { fetchDownload } from '../../src/mexerica/files/client.ts'
import { accountFailure, accountSignal, stillCurrent } from '../account-request.ts'

import type { AccountContext } from '../auth-session.ts'

const DOWNLOAD_TIMEOUT_MS = 10 * 60_000

/**
 * Writes the link's bytes to a private temporary file beside `destination` and renames it into
 * place only while `account` is still the signed-in one; any failure leaves nothing behind.
 */
export async function saveDownload(
  account: AccountContext,
  url: string,
  destination: string,
  timeoutMs = DOWNLOAD_TIMEOUT_MS,
): Promise<void> {
  const signal = accountSignal(account, timeoutMs)
  const temporary = `${destination}.${crypto.randomUUID()}.partial`

  try {
    stillCurrent(account)
    const response = await fetchDownload(url, signal)

    await pipeline(
      Readable.fromWeb(response.body as never),
      createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
      { signal },
    )
    stillCurrent(account)
    await rename(temporary, destination)
  } catch (error) {
    throw accountFailure(account, error)
  } finally {
    await rm(temporary, { force: true })
  }
}
