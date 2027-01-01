// Mexerica: the file provider of pi-installed.ts. Only a connection by key to some providers asks
// before a PDF goes, so Google's address is answered on this computer for the installed Pi.
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { googleRevision, GOOGLE_TERMS } from '../../apps/runtime/image/mexerica/google-files.mjs'
import {
  saveConnection,
  saveGoogleAccess,
} from '../../apps/runtime/image/mexerica/pi-connections.mjs'

import { must } from './binding-access-scenarios.ts'
import { drop, openAgent, reload, shot, type } from './pi-installed-app.ts'
import { artifacts } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { until } from './wikis-app-open.ts'

import type { Stack } from './stack.ts'
import type { Page } from 'playwright-core'

/** What the model does: fetches the file a channel post carried, once, then says something. */
function answerTo(body: string) {
  const sent = body.replaceAll('\\', '')
  const channelId = /channelId ([0-9a-f-]{36})/u.exec(sent)?.[1]
  const before = /"before": (\d+)/u.exec(sent)?.[1]

  if (!channelId || !before || body.includes('functionResponse')) return { text: 'GOOGLE-ANSWER' }

  return {
    functionCall: {
      name: 'mcp__nuphos_tools__channel_read',
      args: { label: 'Get the file', channelId, before: Number(before), limit: 1 },
    },
  }
}

/** Google's address answered here, for the Pi installed with the app. */
export async function fakeGoogle(resources: string) {
  const received: string[] = []
  const server = createServer(async (req, res) => {
    let body = ''

    for await (const chunk of req) body += String(chunk)
    if (req.method !== 'POST') return void res.end('{"models":[]}')
    received.push(body)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(
      `data: ${JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [answerTo(body)] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 1, totalTokenCount: 10 },
      })}\n\n`,
    )
  })

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  server.unref()
  const url = `http://127.0.0.1:${String((server.address() as { port: number }).port)}`
  const cli = join(resources, 'local-runtime', 'adapters', 'pi', 'pi', 'dist', 'bundle', 'cli.js')
  const source = readFileSync(cli, 'utf8')
  const shebang = /^#!.*\n/u.exec(source)?.[0] ?? ''

  // Test only: the installed Pi is pointed at this computer for the one address it would call.
  writeFileSync(
    join(dirname(cli), 'e2e-google.js'),
    `const real = globalThis.fetch
const sent = (input, init) => {
  const url = new URL(input?.url ?? input)
  if (url.hostname === '127.0.0.1') return real(input, init)
  if (url.hostname !== 'generativelanguage.googleapis.com') throw new Error('not in this test')
  const next = ${JSON.stringify(url)} + url.pathname + url.search
  return input instanceof Request ? real(new Request(next, input), init) : real(next, init)
}
Object.defineProperty(globalThis, 'fetch', { get: () => sent, set() {}, configurable: true })
`,
  )
  writeFileSync(cli, `${shebang}import './e2e-google.js'\n${source.slice(shebang.length)}`)

  return received
}

const pdf = Buffer.from(
  `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 44>>stream
BT /F1 18 Tf 20 100 Td (E2E-PDF-TEXT) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
`,
)

/** A Google connection by key, declared as the card that lets an original file go asks. */
export function connectGoogle(dir: string, teamId: string) {
  const model = 'gemini-3.1-pro-preview'
  const id = saveConnection(dir, {
    name: 'Google',
    protocol: 'openai-chat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: [{ id: model, input: ['text', 'image'] }],
    key: 'e2e-google-key',
    start: true,
  })

  saveGoogleAccess(dir, id, {
    teams: {
      [teamId]: {
        status: 'declared',
        termsVersion: GOOGLE_TERMS,
        professional: true,
        adult: true,
        regionEligible: true,
        billingActive: true,
        countryCode: 'BR',
        projectId: 'e2e-project',
        credentialRevision: googleRevision(dir, id),
      },
    },
  })
}

/** An Agent's chat is a channel, whose files arrive through a tool: this records what happens there. */
export async function pdfToAgent(page: Page, stack: Stack, runtimeId: string, received: string[]) {
  const agent = await agentOn(stack, runtimeId, { title: 'Pi files Agent', asks: false })

  await reload(page)
  await openAgent(page, 'Pi files Agent')
  await drop(page, pdfFile())
  await type(page, 'Read this contract')
  await until('the Agent to fetch the file and answer', async () => received.length > 1, 2 * 60_000)
  await agent.idle()
  await shot(page, 'pdf-in-agent-chat')

  return {
    card: await page.locator('[data-decision-card]').first().isVisible(),
    original: received.join('').includes(pdf.toString('base64')),
  }
}

/** In a task the file is part of the message itself, so the card asks before it goes. */
export async function pdfToTask(page: Page, received: string[]) {
  const before = received.length
  const sent = () => received.slice(before).join('')

  await page.getByRole('button', { name: 'New task' }).first().click()
  await page.getByRole('textbox', { name: 'Message' }).waitFor()
  await drop(page, pdfFile())
  await type(page, 'Read this contract')
  const send = page.locator('[data-decision-card]').getByRole('button', { name: 'Approve once' })

  await send.waitFor({ timeout: 90_000 })
  await shot(page, 'pdf-card')
  must(!sent().includes(pdf.toString('base64')), 'nothing to leave before the answer')
  await sleep(1200)
  await send.click()
  await until(
    'the PDF to reach the provider',
    async () => sent().includes(pdf.toString('base64')),
    90_000,
  )
  await shot(page, 'pdf-answered')
}

function pdfFile() {
  const file = join(artifacts, 'deal.pdf')

  writeFileSync(file, pdf)

  return file
}
