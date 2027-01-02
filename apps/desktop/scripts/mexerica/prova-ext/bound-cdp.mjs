import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

export async function extension(browser, path) {
  const { id } = await browser.send('Extensions.loadUnpacked', { path })
  let worker

  for (let i = 0; i < 20 && !worker; i++) {
    const { targetInfos } = await browser.send('Target.getTargets')

    worker = targetInfos.find(
      ({ type, url }) =>
        type === 'service_worker' && url === `chrome-extension://${id}/service-worker.js`,
    )
    if (!worker) await sleep(200)
  }
  assert.ok(worker, 'extension worker did not start')
  const { sessionId } = await browser.send('Target.attachToTarget', {
    targetId: worker.targetId,
    flatten: true,
  })

  return async (expression) => {
    const { result, exceptionDetails } = await browser.send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    )

    if (exceptionDetails) throw new Error('Could not run the extension fixture')

    return result.value
  }
}
