// The channel tables the page loads later: a first try that fails is tried again.
import assert from 'node:assert/strict'

import type { Page } from 'playwright-core'

export async function retryLateChannels(page: Page) {
  let requests = 0

  await page.route('**/app/channels-more-*', async (route) => {
    requests += 1
    if (requests === 1) await route.abort('failed')
    else await route.continue()
  })
  await page.waitForFunction(() =>
    Boolean(
      (window as unknown as { api?: { atlasCancelPosthogOAuth?: unknown } }).api
        ?.atlasCancelPosthogOAuth,
    ),
  )
  await page.evaluate(() => sessionStorage.setItem('mexerica.chunkReloadAt', String(Date.now())))
  const results = await page.evaluate(async () => {
    const call = (
      window as unknown as {
        api: { atlasCancelPosthogOAuth: (teamId: string) => Promise<unknown> }
      }
    ).api.atlasCancelPosthogOAuth
    const run = (name: string) =>
      call(name).then(
        () => 'ok',
        (error: unknown) => String(error),
      )

    return [await run('late-channel-test'), await run('late-channel-test')]
  })

  assert.notEqual(results[0], 'ok', 'the first late channel call meets the failed chunk')
  assert.equal(results[1], 'ok', 'the next call fetches the chunk again and runs')
  assert.equal(requests, 2, 'the retry fetches a fresh copy of the chunk')
  await page.unroute('**/app/channels-more-*')
}
