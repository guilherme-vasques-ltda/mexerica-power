// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LOCALES } from '../../src/i18n/languages.ts'

import { ComponentStore } from './plugin-components.ts'
import { signedMessage } from './release-signing.ts'
import { WhatsappBridgeStream } from './whatsapp-bridge-stream.ts'
import { WHATSAPP_BRIDGE_SPEC } from './whatsapp-bridge-component.ts'
import { whatsappNotice } from './whatsapp-cli-copy.ts'
import { cliWhatsappProgram } from './whatsapp-cli-update.ts'

import type { ComponentRelease, ComponentSpec, Fetch } from './plugin-components.ts'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const PUBLIC = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const stranger = generateKeyPairSync('ed25519').privateKey
const BASE = 'https://example.invalid'
const AT = WHATSAPP_BRIDGE_SPEC.path
const FEED = `${AT}/latest.json`

/** Versions signed and whole that do not work: one ends at once, the others never answer well. */
const BROKEN: Record<string, string> = {
  '0.3.0': 'process.exit(1)',
  '0.3.1': 'process.stdin.resume()',
  '0.3.2': `process.stdin.on('data', () => process.stdout.write('{"t":"res","id":1,"ok":false}\\n'))`,
}

/**
 * A program that says its version and the session it finds, then answers each line it gets. With
 * no session, as when it is tried out, it answers as the bridge does, after other lines and in
 * two pieces.
 */
const program = (version: string) =>
  Buffer.from(
    BROKEN[version] ??
      `
import { existsSync, readFileSync } from 'node:fs'
const paired = process.env.MEXERICA_WHATSAPP_HOST_DIR + '/paired'
if (existsSync(paired)) {
  const session = readFileSync(paired, 'utf8')
  process.stdout.write('${version} ' + session + ' ' + process.env.MEXERICA_WHATSAPP_HOST_KEY)
  process.stdin.on('data', (line) => process.stdout.write('${version} sent ' + line))
} else {
  process.stdout.write('starting\\n{"t":"evt","e":"hello","p":{}}\\n{"t":"res"')
  process.stdin.on('data', (line) => {
    const { id } = JSON.parse(String(line))
    process.stdout.write(',"id":' + id + ',"ok":true,"r":{}}\\n')
  })
}
`,
  )

const release = (version: string): ComponentRelease => ({
  version,
  files: [
    {
      name: 'host.mjs',
      sha256: createHash('sha256').update(program(version)).digest('hex'),
      size: program(version).length,
    },
  ],
})
const SPEC: ComponentSpec = { ...WHATSAPP_BRIDGE_SPEC, bundled: release('0.1.0') }

function site() {
  const files = new Map<string, Buffer>()
  const calls: string[] = []
  let gate: Promise<unknown> = Promise.resolve()
  const fetch: Fetch = async (url) => {
    const name = url.slice(BASE.length + 1)

    calls.push(name)
    if (name.endsWith('host.mjs')) await gate
    const bytes = files.get(name)

    return {
      ok: Boolean(bytes),
      status: bytes ? 200 : 404,
      arrayBuffer: async () => new Uint8Array(bytes ?? Buffer.alloc(0)).buffer,
    }
  }

  return {
    files,
    calls,
    fetch,
    hold(open: Promise<unknown>) {
      gate = open
    },
    publish(version: string, key = privateKey) {
      const feed = Buffer.from(JSON.stringify(release(version)))

      files.set(`${AT}/${version}/host.mjs`, program(version))
      files.set(FEED, feed)
      files.set(
        `${FEED}.sig`,
        Buffer.from(sign(null, signedMessage(FEED, feed), key).toString('base64')),
      )
    },
  }
}

/** A computer paired on 0.1.0, installed while the site had no feed. */
async function computer(enabled = () => true, waitMs = 5_000) {
  const root = mkdtempSync(path.join(tmpdir(), 'mexerica-whatsapp-cli-'))
  const sessions = path.join(root, 'sessions')
  const web = site()
  const said: string[] = []
  let now = 0
  let offline = false
  const store = new ComponentStore(SPEC, path.join(root, 'component'), {
    base: BASE,
    publicKey: PUBLIC,
    fetch: (url, init) => (offline ? Promise.reject(new Error('offline')) : web.fetch(url, init)),
  })

  mkdirSync(sessions)
  writeFileSync(path.join(sessions, 'paired'), 'my-number')
  web.files.set(`${AT}/0.1.0/host.mjs`, program('0.1.0'))
  const resolve = cliWhatsappProgram({
    enabled,
    waitMs,
    answerMs: 2_000,
    now: () => now,
    say: (line) => said.push(line),
  })

  await resolve(store)

  return {
    web,
    said,
    store,
    open: () => resolve(store),
    later: () => {
      now += 60 * 60_000
    },
    unplug: () => {
      offline = true
    },
    connect() {
      const out: string[] = []
      const stream = new WhatsappBridgeStream(() => resolve(store), sessions, Buffer.alloc(32, 7))

      stream.addEventListener('message', (event) => out.push(String(event.data)))

      return { stream, out }
    },
  }
}

async function until(ready: () => boolean) {
  const end = Date.now() + 10_000

  while (!ready()) {
    assert.ok(Date.now() < end, 'nothing happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const KEY = Buffer.alloc(32, 7).toString('hex')

test('a paired 0.1.0 moves to the signed version on the next connection, with the same session', async () => {
  const pc = await computer()

  pc.later()
  pc.web.publish('0.2.0')
  const { stream, out } = pc.connect()

  await until(() => out.length > 0)
  assert.equal(out[0], `0.2.0 my-number ${KEY}`)
  assert.equal(pc.store.state().previous?.version, '0.1.0')
  assert.deepEqual(pc.said, [whatsappNotice('updated', { from: '0.1.0', to: '0.2.0' })])
  stream.close()
})

test('a connection already open keeps its program, and what it is sending goes on', async () => {
  const pc = await computer()
  const first = pc.connect()

  await until(() => first.out.length > 0)
  pc.later()
  pc.web.publish('0.2.0')
  const second = pc.connect()

  await until(() => second.out.length > 0)
  assert.match(second.out[0], /^0\.2\.0 /u)
  first.stream.send('photo')
  await until(() => first.out.length > 1)
  assert.equal(first.out[1], '0.1.0 sent photo')
  assert.equal(first.stream.readyState, 1)
  first.stream.close()
  second.stream.close()
})

for (const [what, spoil] of [
  ['a feed signed by someone else', (pc) => pc.web.publish('0.2.0', stranger)],
  ['a feed with no signature', (pc) => pc.web.files.delete(`${FEED}.sig`)],
  [
    'a file that does not match',
    (pc) => pc.web.files.set(`${AT}/0.2.0/host.mjs`, Buffer.from('evil')),
  ],
  ['a file that is not there', (pc) => pc.web.files.delete(`${AT}/0.2.0/host.mjs`)],
  ['no internet', (pc) => pc.unplug()],
] as [string, (pc: Awaited<ReturnType<typeof computer>>) => unknown][])
  test(`${what}: the installed version keeps running, said once`, async () => {
    const pc = await computer()

    pc.web.publish('0.2.0')
    spoil(pc)
    for (const _ of [1, 2]) {
      pc.later()
      const { stream, out } = pc.connect()

      await until(() => out.length > 0)
      assert.match(out[0], /^0\.1\.0 my-number/u)
      stream.close()
    }
    assert.equal(pc.store.state().installed?.version, '0.1.0')
    assert.deepEqual(pc.said, [whatsappNotice('failed', { from: '0.1.0' })])
  })

for (const version of Object.keys(BROKEN))
  test(`a signed ${version} that does not work is never switched to, nor tried again`, async () => {
    const pc = await computer()

    pc.web.publish(version)
    pc.web.calls.length = 0
    for (const _ of [1, 2, 3]) {
      pc.later()
      const { stream, out } = pc.connect()

      await until(() => out.length > 0)
      assert.match(out[0], /^0\.1\.0 my-number/u)
      stream.close()
    }
    assert.equal(pc.store.state().installed?.version, '0.1.0')
    assert.equal(pc.web.calls.filter((name) => name.endsWith('host.mjs')).length, 1)
    assert.deepEqual(pc.said, [whatsappNotice('failed', { from: '0.1.0' })])

    pc.later()
    pc.web.publish('0.4.0')
    assert.match(await pc.open(), /0\.4\.0/u)
    assert.equal(pc.store.state().previous?.version, '0.1.0')
  })

test('a slow download does not hold the connection: the next one gets the new version', async () => {
  const pc = await computer(() => true, 20)
  const gate = new EventEmitter()

  pc.later()
  pc.web.publish('0.2.0')
  pc.web.hold(once(gate, 'open'))
  assert.match(await pc.open(), /0\.1\.0/u)
  assert.deepEqual(pc.said, [])
  gate.emit('open')
  await until(() => pc.said.length > 0)
  assert.deepEqual(pc.said, [whatsappNotice('ready', { from: '0.1.0', to: '0.2.0' })])
  assert.match(await pc.open(), /0\.2\.0/u)
})

test('connections opened together share one update, and the site is not asked every time', async () => {
  const pc = await computer()

  pc.later()
  pc.web.publish('0.2.0')
  pc.web.calls.length = 0
  const opened = await Promise.all([pc.open(), pc.open(), pc.open()])

  for (const file of opened) assert.match(file, /0\.2\.0/u)
  assert.equal(pc.web.calls.filter((name) => name.endsWith('host.mjs')).length, 1)
  assert.equal(pc.said.length, 1)
  pc.web.calls.length = 0
  await pc.open()
  assert.deepEqual(pc.web.calls, [])
})

test('with nothing newer, or automatic updates off, nothing changes and nothing is said', async () => {
  const same = await computer()

  same.later()
  same.web.publish('0.1.0')
  assert.match(await same.open(), /0\.1\.0/u)
  assert.deepEqual(same.said, [])

  const off = await computer(() => false)

  off.later()
  off.web.publish('0.2.0')
  off.web.calls.length = 0
  assert.match(await off.open(), /0\.1\.0/u)
  assert.deepEqual([off.said, off.web.calls], [[], []])
})

test('an installed file changed on disk is still refused', async () => {
  const pc = await computer()

  writeFileSync(await pc.open(), 'evil')
  await assert.rejects(pc.open(), /does not match its checksum/u)
})

test('the notices are in the language of the terminal, with the versions in them', () => {
  const versions = { from: '0.1.0', to: '0.2.0' }

  for (const notice of ['updated', 'ready', 'failed'] as const) {
    const english = whatsappNotice(notice, versions, { LANG: 'en_US.UTF-8' })

    for (const { code } of LOCALES) {
      const text = whatsappNotice(notice, versions, { LANG: `${code.replace('-', '_')}.UTF-8` })

      assert.match(text, /WhatsApp/u)
      if (notice !== 'ready') assert.ok(text.includes('0.1.0'), text)
      if (notice !== 'failed') assert.ok(text.includes('0.2.0'), text)
      assert.doesNotMatch(text, /[{}]/u)
      if (code !== 'en') assert.notEqual(text, english)
    }
  }
  assert.match(whatsappNotice('failed', versions, { LC_ALL: 'C', LANG: 'pt_BR' }), /^Could not/u)
})

test('the CLI host gives its connections this program and the switch the computer already has', () => {
  const host = readFileSync(new URL('../main/local-runtime/cli-host.ts', import.meta.url), 'utf8')

  assert.match(host, /enabled: \(\) => readCliAutoInstall\(dataDir\)\.enabled/u)
  assert.match(host, /'component'\),\s*whatsappProgram,/u)
})
