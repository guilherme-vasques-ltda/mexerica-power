// Mexerica: Google as the run-pi-*files.ts scripts need it: its address answered on this computer, and a
// connection by key whose declaration, which lets an original file go, is made and taken back.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { googleRevision, GOOGLE_TERMS } from '../../apps/runtime/image/mexerica/google-files.mjs'
import {
  saveConnection,
  saveGoogleAccess,
} from '../../apps/runtime/image/mexerica/pi-connections.mjs'

import { dispatched } from './mexerica-ai-steps.ts'
import { artifacts, freePorts } from './processes.ts'
import { DESKTOP_DIR } from './second-computer.ts'

const MODEL = 'gemini-3.1-pro-preview'
const builtDir = process.env.RUNTIME_DIR ?? join(DESKTOP_DIR, 'build', 'local-runtime', 'linux-x64')

export const received: string[] = []

const said = (_body: string): object => ({ text: `ANSWER-${String(received.length)}` })

/** Google's answer to every request: by default the same words, whatever it carries. */
export async function startGoogle(answer = said) {
  const [port] = await freePorts(1)
  const server = createServer(async (req, res) => {
    let body = ''

    for await (const chunk of req) body += String(chunk)
    if (req.method !== 'POST') return void res.end('{"models":[]}')
    received.push(body)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(
      `data: ${JSON.stringify({
        candidates: [
          {
            content: { role: 'model', parts: [answer(body)] },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 1, totalTokenCount: 10 },
      })}\n\n`,
    )
  })

  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))

  return `http://127.0.0.1:${String(port)}`
}

/** What the model does: fetches the file of the last post as its wake tells it to, then says something. */
export function fetchThenSay(body: string) {
  const turns = (JSON.parse(body) as { contents: { parts: Record<string, any>[] }[] }).contents
  const last = turns.findLastIndex(({ parts }) => parts.some((p) => p.text?.includes('"getFiles"')))
  const wake = JSON.stringify(turns[last] ?? '').replaceAll('\\', '')
  const before = /"before": (\d+)/u.exec(wake)?.[1]
  const channelId = /channelId ([0-9a-f-]{36})/u.exec(wake)?.[1]
  const fetched = turns.slice(last + 1).some(({ parts }) => parts.some((p) => p.functionResponse))

  if (!before || !channelId || fetched) return { text: 'READ' }

  const { tool: name, args } = dispatched('channel_read', {
    label: 'Get the file',
    channelId,
    before: Number(before),
    limit: 1,
  })

  return { functionCall: { name, args } }
}

/** The built runtime, whose Pi reaches `google` at Google's address and nobody else. */
export function bundleWith(google: string) {
  const root = join(artifacts, 'pi-files-bundle')

  cpSync(builtDir, root, { recursive: true })
  pointPi(root, google)

  return root
}

/** Points the Pi of the runtime in `root` at `google`, in place. */
export function pointPi(root: string, google: string) {
  const cli = join(root, 'adapters', 'pi', 'pi', 'dist', 'bundle', 'cli.js')
  const source = readFileSync(cli, 'utf8')
  const shebang = /^#!.*\n/u.exec(source)?.[0] ?? ''

  writeFileSync(join(cli, '..', 'e2e-google.js'), googleOnly(google))
  writeFileSync(cli, `${shebang}import './e2e-google.js'\n${source.slice(shebang.length)}`)
}

const googleOnly = (google: string) => `
const real = globalThis.fetch
const sent = (input, init) => {
  const url = new URL(input?.url ?? input)
  if (url.hostname === '127.0.0.1') return real(input, init)
  if (url.hostname !== 'generativelanguage.googleapis.com') throw new Error('not in this test')
  const next = ${JSON.stringify(google)} + url.pathname + url.search
  return input instanceof Request ? real(new Request(next, input), init) : real(next, init)
}
Object.defineProperty(globalThis, 'fetch', { get: () => sent, set() {}, configurable: true })
`

/** One page that says E2E-PDF-TEXT. */
export const pdf = Buffer.from(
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

/** Saves the connection in Pi's home for one person; returns what declares it, or takes that back. */
export function connectGoogle(userHome: string, teamId: string) {
  const dir = join(userHome, 'pi-home', '.pi', 'agent')

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const id = saveConnection(dir, {
    name: 'Google',
    protocol: 'openai-chat',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: [{ id: MODEL, input: ['text', 'image'] }],
    key: 'e2e-google-key',
    start: true,
  })

  return (status: 'declared' | 'revoked'): void =>
    saveGoogleAccess(dir, id, {
      teams: {
        [teamId]: {
          status,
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
