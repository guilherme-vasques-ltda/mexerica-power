import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { before, test } from 'node:test'

import { editPackage } from '../../../electron/main/mexerica/engine/edit-inventory.ts'

import { prepareEditor } from './edit-prepare.mjs'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const edit = (before, oldText, newText) => ({
  operation: 'edit',
  before,
  input: { oldText, newText },
})
const write = (before, content) => ({ operation: 'write', before, input: { content } })
const refused = { refused: true }
const limit = 32 * 1024

let distribution
let artifact
let source

before(async () => {
  distribution = await mkdtemp(path.join(tmpdir(), 'mexerica-edit-test-'))
  artifact = path.join(distribution, editPackage.file)
  await prepareEditor(distribution)
  source = await readFile(artifact)
})

test.after(async () => {
  if (distribution) await rm(distribution, { recursive: true, force: true })
})

function run(request, { permission = true, offline = true, extra } = {}) {
  return new Promise((resolve, reject) => {
    const args = [...(permission ? ['--permission'] : []), '--input-type=module', '-']
    const child = spawn(process.execPath, args, {
      cwd: distribution,
      env: offline ? { PI_OFFLINE: '1' } : {},
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
      timeout: 5000,
    })
    const messages = []
    const output = []

    child.on('error', reject)
    child.stdin.on('error', reject)
    child.stdout.on('data', (data) => output.push(data))
    child.stderr.on('data', (data) => output.push(data))
    child.on('message', (message) => messages.push(message))
    child.on('close', (code, signal) => {
      try {
        assert.equal(signal, null)
        assert.equal(code, 0)
        assert.equal(Buffer.concat(output).toString(), '')
        assert.equal(messages.length, 1)
        resolve(messages[0])
      } catch (error) {
        reject(error)
      }
    })
    child.send(request, (error) => {
      if (error) reject(error)
    })
    if (extra)
      child.send(extra, (error) => {
        if (error) reject(error)
      })
    child.stdin.end(source)
  })
}

test('prepareEditor publishes only the pinned artifact and notices', async () => {
  assert.deepEqual(
    (await readdir(distribution)).sort(),
    [editPackage.file, editPackage.notices].sort(),
  )
  const notices = await readFile(path.join(distribution, editPackage.notices))

  assert.equal(sha256(source), editPackage.sha256)
  assert.equal(sha256(notices), editPackage.noticesSha256)
  assert.match(notices.toString(), /@earendil-works\/pi-coding-agent 1\.8\.0/u)
  assert.match(notices.toString(), /typebox 1\.3\.27/u)
})

test('Pi edits preserve BOM and line endings and support fuzzy matching', async () => {
  assert.deepEqual(await run(edit('\uFEFFcafé\r\nfim\r\n', 'café\n', 'chá\nmais\n')), {
    text: '\uFEFFchá\r\nmais\r\nfim\r\n',
  })
  assert.deepEqual(await run(edit('“pi”\nfim', '"pi"', 'novo')), { text: 'novo\nfim' })
  assert.deepEqual(await run(edit('x', 'x', '')), { text: '' })
})

test('Pi writes create and replace only the in-memory file; IPC answers only once', async () => {
  assert.deepEqual(await run(write(null, 'olá\n'), { extra: write(null, 'ignorar') }), {
    text: 'olá\n',
  })
  assert.deepEqual(await run(write('', '')), { text: '' })
  assert.deepEqual(await run(write('antes', 'depois')), { text: 'depois' })
  assert.deepEqual(
    (await readdir(distribution)).sort(),
    [editPackage.file, editPackage.notices].sort(),
  )
})

test('invalid or ambiguous requests refuse without sending Pi errors or paths', async () => {
  const cases = [
    { operation: 'read', before: 'x', input: {} },
    { operation: 'write', before: 42, input: { content: '' } },
    { operation: 'write', before: null, input: { content: '', path: '/outside' } },
    { operation: 'edit', before: 'x', input: null },
    { operation: 'edit', before: 'x', input: { edits: [{ oldText: 'x', newText: 'y' }] } },
    { ...write(null, ''), cwd: '/outside' },
    edit(null, 'x', 'y'),
    edit('x', 'missing', 'y'),
    edit('xx', 'x', 'y'),
    edit('x', 'x', 'x'),
    edit('x', '', 'y'),
  ]
  await Promise.all(cases.map(async (request) => assert.deepEqual(await run(request), refused)))
  assert.deepEqual(await run(write(null, 'x'), { permission: false }), refused)
  assert.deepEqual(await run(write(null, 'x'), { offline: false }), refused)
})

test('bounds use UTF-8 bytes before and after Pi transforms the text', async () => {
  const full = 'é'.repeat(limit / 2)
  const over = full + 'x'
  const cases = [
    write(null, over),
    write(over, ''),
    edit('x', over, ''),
    edit('x', 'x', over),
    edit('x' + full.slice(1), 'x', 'xyz'),
    edit('\uFEFFx', 'x', full),
    edit('x\r\n', 'x\r\n', '\n'.repeat(limit / 2 + 1)),
    write(null, '\uD800'),
  ]
  assert.deepEqual(await run(write(null, full)), { text: full })
  assert.deepEqual(await run(edit(full, full, 'x')), { text: 'x' })
  assert.deepEqual(await run(edit('x', 'x', full)), { text: full })
  await Promise.all(cases.map(async (request) => assert.deepEqual(await run(request), refused)))
})
