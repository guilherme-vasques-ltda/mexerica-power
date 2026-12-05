#!/usr/bin/env bun
// WhatsApp pilot (W0): pairs one throwaway number through the bridge, keeps its session sealed in
// MongoDB, and optionally answers a message that is exactly a chosen word. Not for production; needs MEXERICA_WHATSAPP=true, the
// bridge running (apps/whatsapp-bridge) and the session key set.
//
//   bun scripts/mexerica-whatsapp-pilot.ts [--account pilot] [--port 7472]
//        [--pair-phone 5511999990000] [--reply-word <word>] [--logout]
//
// The QR (or the pairing code) is shown only on the page at http://127.0.0.1:<port>/<secret>/,
// whose secret path is written to a file only the operator can read (named in the log); never
// in the log itself. Phone numbers in the log are masked. Restart the script to check that the number
// reconnects from the sealed session without a new QR.

import { randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { renderSVG } from 'uqr'

import { config } from '../src/config'
import { closeDb, connectDb } from '../src/lib/db'
import { BridgeClient, dialBridge } from '../src/mexerica/whatsapp/bridge-client'
import { sessionSealKeys } from '../src/mexerica/whatsapp/session-crypto'
import { mongoSealedRows } from '../src/mexerica/whatsapp/session-rows'
import { sealedSessionVault } from '../src/mexerica/whatsapp/session-vault'

import type { BridgeEvents } from '../src/mexerica/whatsapp/bridge-client'

function args(): Map<string, string | true> {
  const out = new Map<string, string | true>()
  const list = process.argv.slice(2)

  for (let index = 0; index < list.length; index++) {
    const name = list[index] as string
    const next = list[index + 1]

    if (!name.startsWith('--')) throw new Error(`Unexpected argument: ${name}`)
    if (next && !next.startsWith('--')) {
      out.set(name.slice(2), next)
      index++
    } else out.set(name.slice(2), true)
  }

  return out
}

const mask = (jid: string) => {
  const digits = jid.split('@')[0]?.split(':')[0] ?? ''

  return digits.length > 4 ? `••••${digits.slice(-4)}` : '••••'
}
const mb = (bytes: unknown) => `${Math.round(Number(bytes) / 1048576)} MB`

const options = args()
const known = new Set(['account', 'port', 'pair-phone', 'reply-word', 'logout'])
const unknown = [...options.keys()].filter((name) => !known.has(name))

if (unknown.length) throw new Error(`Unknown argument: --${unknown.join(' --')}`)
const settings = config.mexericaWhatsapp

if (!settings.enabled) throw new Error('MEXERICA_WHATSAPP is not true')
if (!settings.bridgeToken) throw new Error('MEXERICA_WHATSAPP_BRIDGE_TOKEN is not set')
const account = String(options.get('account') ?? 'pilot')
const port = Number(options.get('port') ?? 7472)
const replyWord = options.get('reply-word')
const pairPhone = options.get('pair-phone')
const sealKeys = sessionSealKeys(settings.sessionKey, settings.sessionKeyPrevious)
const page: { qr?: string; code?: string; state: string; rss?: string } = { state: 'starting' }
const startedAt = Date.now()
const secret = randomBytes(18).toString('base64url')

await connectDb()
const vault = sealedSessionVault(mongoSealedRows(), () => sealKeys)
let client: BridgeClient | undefined

async function open(): Promise<void> {
  const next = new BridgeClient({
    dial: dialBridge(settings.bridgeUrl),
    token: settings.bridgeToken!,
    vault,
  })

  next.on('account.qr', ({ account: from, qr }) => {
    if (from !== account) return
    page.qr = qr
    page.state = 'waiting for scan'
  })
  next.on('account.state', ({ account: from, state, reason }) => {
    if (from !== account) return
    page.state = state
    if (state === 'open') {
      page.qr = undefined
      page.code = undefined
    }
    const why = reason ? ` (${reason})` : ''

    console.log(`state: ${state}${why} after ${Date.now() - startedAt} ms`)
  })
  next.on('message.received', (message: BridgeEvents['message.received']) => {
    if (message.account !== account) return
    const direction = message.fromMe ? 'sent by the phone to' : 'from'
    const where = message.group ? ', group' : ''
    const size = message.text?.length ?? 0

    console.log(
      `message ${direction} ${mask(message.chat)}: ${message.kind}, ${size} chars${where}`,
    )
    if (
      message.fromMe ||
      message.group ||
      message.kind !== 'text' ||
      typeof replyWord !== 'string' ||
      message.text?.trim() !== replyWord
    ) {
      return
    }
    next
      .request('message.send', {
        account,
        to: message.chat,
        text: `Recebido pelo piloto do Mexerica (${message.text?.length ?? 0} caracteres).`,
        quote: { id: message.id, text: message.text },
      })
      .then(() => console.log(`replied to ${mask(message.chat)}`))
      .catch((error: Error) => console.log(`reply failed: ${error.message}`))
  })
  next.onClose = () => {
    if (client !== next) return
    page.state = 'bridge disconnected; retrying'
    console.log('bridge connection closed; retrying in 2 s')
    setTimeout(() => void open().catch(retry), 2000)
  }
  const hello = await next.connect()

  client = next
  console.log(`bridge ${hello.bridge} connected`)
  await runCommands(next, 0)
}

/** Retries the account commands with a growing wait (the vault may be briefly down). */
async function runCommands(bridge: BridgeClient, attempt: number): Promise<void> {
  try {
    await commands(bridge)
  } catch (error) {
    const code = error instanceof BridgeError ? error.code : 'error'
    const delay = Math.min(60_000, 2000 * 2 ** attempt)

    console.log(`command failed (${code}); retrying in ${delay / 1000} s`)
    setTimeout(() => {
      if (client === bridge) void runCommands(bridge, attempt + 1)
    }, delay)
  }
}

/** The vault is the server's: when the bridge could not confirm, delete it here until it holds. */
async function deleteSession(attempt = 0): Promise<void> {
  try {
    await vault.clear(account)
  } catch {
    const delay = Math.min(60_000, 1000 * 2 ** attempt)

    console.log(`session not deleted yet; retrying in ${delay / 1000} s`)
    await new Promise((resolve) => setTimeout(resolve, delay))

    return deleteSession(attempt + 1)
  }
}

async function commands(bridge: BridgeClient): Promise<void> {
  if (options.has('logout')) {
    await bridge.request('account.start', { account })
    await new Promise((resolve) => setTimeout(resolve, 5000))
    const { cleared } = (await bridge.request('account.logout', { account })) as {
      cleared?: boolean
    }

    console.log('device unlinked')
    if (!cleared) await deleteSession()
    console.log('session deleted')
    await closeDb()
    process.exit(0)
  }
  await bridge.request('account.start', { account })
  if (typeof pairPhone !== 'string') return
  try {
    const { code } = (await bridge.request('account.pairingCode', {
      account,
      phone: pairPhone,
    })) as { code: string }

    page.code = code
  } catch (error) {
    if (!(error instanceof BridgeError && error.code === 'already_paired')) throw error
    console.log('already paired; no code needed')
  }
}

function retry(error: unknown): void {
  console.log(
    `bridge not reachable (${error instanceof Error ? error.message : 'error'}); retrying in 5 s`,
  )
  setTimeout(() => void open().catch(retry), 5000)
}

Bun.serve({
  hostname: '127.0.0.1',
  port,
  fetch(request) {
    const url = new URL(request.url)

    const noStore = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }

    if (url.pathname === `/${secret}/state`) {
      return Response.json(
        {
          state: page.state,
          rss: page.rss,
          code: page.code,
          qr: page.qr ? renderSVG(page.qr, { border: 2 }) : undefined,
        },
        { headers: noStore },
      )
    }
    if (url.pathname !== `/${secret}/`) return new Response('Not found', { status: 404 })

    return new Response(
      `<!doctype html><meta charset="utf-8"><title>WhatsApp pilot</title>
<body style="font-family:sans-serif;text-align:center">
<h1>Piloto do WhatsApp</h1><p id="s"></p><p id="c" style="font-size:2em;letter-spacing:.2em"></p>
<div id="q" style="width:320px;margin:auto"></div>
<script>
async function tick(){const r=await fetch('state');const d=await r.json();
document.getElementById('s').textContent=d.state+(d.rss?' · bridge '+d.rss:'');
document.getElementById('c').textContent=d.code||'';
document.getElementById('q').innerHTML=d.qr||''}
tick();setInterval(tick,2000)
</script>`,
      { headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } },
    )
  },
})
const urlFile = join(mkdtempSync(join(tmpdir(), 'mexerica-whatsapp-pilot-')), 'page.url')

writeFileSync(urlFile, `http://127.0.0.1:${port}/${secret}/\n`, { mode: 0o600, flag: 'wx' })
console.log(`pilot page ready; its address is in ${urlFile}`)

setInterval(() => {
  client
    ?.request('stats')
    .then((stats) => {
      const { rss, accounts } = stats as { rss: number; accounts: unknown[] }

      page.rss = mb(rss)
      console.log(`bridge rss ${mb(rss)}, ${accounts.length} account(s)`)
    })
    .catch(() => {})
}, 30_000)

await open().catch(retry)
