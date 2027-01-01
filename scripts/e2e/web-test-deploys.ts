// The deploys of web-test.ts: the API, then the page's own server, replaced while the page stays up.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { signalGroup, until } from './processes.ts'

import type { Stack } from './stack.ts'
import type { ChildProcess } from 'node:child_process'
import type { Page } from 'playwright-core'

/** What the platform that runs the API gives a replica to leave before killing it. */
const GRACE_MS = 30_000

/** A new replica is ready behind the proxy, then the old one is told to leave. */
async function replaceBackend(stack: Stack, old: ChildProcess) {
  const next = stack.startBehindProxy()

  await until('the new replica', async () => (await fetch(`${next.url}/health/ready`)).ok)
  const gone = once(old, 'exit')

  signalGroup(old, 'SIGTERM')
  const kill = setTimeout(() => signalGroup(old, 'SIGKILL'), GRACE_MS)

  await gone
  clearTimeout(kill)

  return next.child
}

/** Three deploys of the API and one of the page's server, each in the middle of an answer, which ends
 * once on a page that stayed up. */
export async function replaceServers(
  stack: Stack,
  page: Page,
  open: () => Promise<void>,
  restartWeb: () => Promise<void>,
) {
  let serving = stack.firstBackend

  const desk = page.locator('.workspace-desk')
  const box = page.getByRole('textbox', { name: 'Mensagem' }).first()
  const started = desk.getByText('Olhei os pedidos de hoje')
  const ended = desk.getByText('lista de compras de amanhã')

  for (let roll = 1; roll <= 4; roll++) {
    const question = `Como estão os pedidos da padaria na troca ${String(roll)}?`
    const asked = desk.getByText(question)
    const answers = await ended.count()
    const starts = await started.count()
    const endsOnce = async () => {
      await until(`the answer of swap ${String(roll)}`, async () => (await ended.count()) > answers)
      await page.waitForTimeout(1500)
      assert.equal(await asked.count(), 1, 'the question shows once')
      assert.equal(await started.count(), starts + 1, 'the answer begins once')
      assert.equal(await ended.count(), answers + 1, 'the answer ends once')
    }

    await box.click()
    await page.keyboard.type(question)
    await page.keyboard.press('Enter')
    await until('the answer to start', async () => (await started.count()) > starts)
    if (roll <= 3) serving = await replaceBackend(stack, serving)
    else await restartWeb()
    assert.equal(await ended.count(), answers, 'the swap met the answer unfinished')
    writeFileSync(join(dirname(stack.acpLog), `swap-${String(roll)}`), '')
    await endsOnce()
    await page.reload()
    await open()
    await endsOnce()
  }
}
