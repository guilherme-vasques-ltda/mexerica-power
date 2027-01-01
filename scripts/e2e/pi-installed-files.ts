// Mexerica: the PDF of pi-installed.ts. Only a connection by key to some providers asks before a file
// goes, so the installed Pi gets one to Google, whose address is answered on this computer.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { must } from './binding-access-scenarios.ts'
import { dispatched } from './mexerica-ai-steps.ts'
import { fetchThenSay, pdf, pointPi, received, startGoogle } from './pi-google.ts'
import { drop, openAgent, reload, shot, type } from './pi-installed-app.ts'
import { artifacts } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { until } from './wikis-app-open.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

const REPLY = 'PDF-ANSWERED'

/** As a model does in a chat: fetches the file, posts one answer there, then stops. */
function fetchThenPost(body: string) {
  const next = fetchThenSay(body)
  const channelId = /channelId ([0-9a-f-]{36})/u.exec(body.replaceAll('\\', ''))?.[1]

  if ('functionCall' in next || !channelId || body.includes(REPLY)) return next

  const { tool: name, args } = dispatched('channel_post', {
    label: 'Reply',
    channelId,
    text: REPLY,
  })

  return { functionCall: { name, args } }
}

/** Test only: the installed Pi calls this computer and nobody else, until the return puts it back. */
export async function fakeGoogle(resources: string) {
  const root = join(resources, 'local-runtime')
  const cli = join(root, 'adapters', 'pi', 'pi', 'dist', 'bundle', 'cli.js')
  const original = readFileSync(cli, 'utf8')

  pointPi(root, await startGoogle(fetchThenPost))

  return () => writeFileSync(cli, original)
}

/** A PDF dropped on an Agent's chat: nothing of the original leaves before Approve once. */
export async function pdfToAgent(page: Page, stack: Stack, runtimeId: string) {
  const agent = await agentOn(stack, runtimeId, { title: 'Pi files Agent', asks: false })
  const file = join(artifacts, 'deal.pdf')
  const left = () => received.join('').includes(pdf.toString('base64'))

  writeFileSync(file, pdf)
  await reload(page)
  await openAgent(page, 'Pi files Agent')
  // The composer of the chat left behind answers to the same name until this one's is drawn.
  await page.locator('[role="textbox"][aria-placeholder="Message Pi files Agent"]').waitFor()
  await drop(page, file)
  await type(page, 'Read this contract')
  const send = page.locator('[data-decision-card]').getByRole('button', { name: 'Approve once' })

  await send.waitFor({ timeout: 2 * 60_000 })
  await shot(page, 'pdf-card')
  must(!left(), 'nothing of the original to leave before the answer')
  await sleep(1200)
  await send.click()
  await until('the PDF to reach the provider', async () => left(), 90_000)
  await agent.idle()
  await page.getByText(REPLY, { exact: true }).last().waitFor({ timeout: 30_000 })
  await page.getByText(/^Needs your input:/u).waitFor({ state: 'hidden', timeout: 30_000 })
  await shot(page, 'pdf-answered')
}
