import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'

import { COPY_TRANSFER_MAX_BYTES } from '../../shared/mexerica/copy-transfer.ts'

import { copiedFileFormats, removeStaleCopies, safeCopiedName } from './copy-transfer-files.ts'
import { supportsTransferClipboard } from './copy-transfer-support.ts'
import { createTransferClipboard } from './copy-transfer.ts'

import type { TransferGroup } from '../fileTransfer/types.ts'
import type { TestContext } from 'node:test'

const source = { teamId: 'team', channelId: 'channel', groupId: 'group', fileId: 'file' }
const bytes = Uint8Array.of(0, 255, 90)

function group(name = 'Proposta São João.PDF'): TransferGroup {
  return {
    groupId: source.groupId,
    direction: 'download',
    status: 'ready',
    label: null,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    files: [
      {
        id: source.fileId,
        fileName: name,
        relPath: name,
        size: bytes.length,
        contentType: 'application/pdf',
        status: 'ready',
        downloadUrl: 'https://store.invalid/document',
      },
    ],
  }
}

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'transfer-clipboard-'))
  const directory = join(root, 'copies')
  let clipboard = 'previous clipboard content'
  const write = t.mock.fn(async (path: string) => {
    clipboard = path
  })
  const hold = () => {
    const before = clipboard

    return async () => (clipboard === before ? ('same' as const) : ('changed' as const))
  }
  const copy = createTransferClipboard(() => directory, write, hold)
  const page = new AbortController()
  const account = new AbortController()

  t.after(() => rm(root, { recursive: true, force: true }))

  return {
    root,
    directory,
    write,
    clipboard: () => clipboard,
    copyElsewhere: (content: string) => {
      clipboard = content
    },
    account,
    page,
    copy: (resolve: () => Promise<TransferGroup | null>, focused = () => true) =>
      copy(source, async () => ({ signal: account.signal, resolve }), page.signal, focused),
  }
}

test('copies original bytes with their accented name and rechecks access before writing', async (t) => {
  const testCopy = await fixture(t)
  const resolve = t.mock.fn(async () => group())
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(bytes))

  assert.equal(await testCopy.copy(resolve), 'copied')
  assert.equal(resolve.mock.callCount(), 2)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(basename(testCopy.clipboard()), group().files[0].fileName)
  assert.deepEqual(await readFile(testCopy.clipboard()), Buffer.from(bytes))
  if (process.platform !== 'win32') {
    assert.equal((await lstat(testCopy.clipboard())).mode & 0o777, 0o600)
    assert.equal((await lstat(dirname(testCopy.clipboard()))).mode & 0o777, 0o700)
  }
})

test('a failed native write or revalidation preserves the previous copy and removes the staging file', async (t) => {
  const testCopy = await fixture(t)

  t.mock.method(globalThis, 'fetch', async () => new Response(bytes))
  assert.equal(await testCopy.copy(async () => group('previous.pdf')), 'copied')
  const previous = testCopy.clipboard()
  const staged = await readdir(testCopy.directory)
  const resolve = t.mock.fn(async (): Promise<TransferGroup | null> => group())

  resolve.mock.mockImplementationOnce(async () => null, 1)
  assert.equal(await testCopy.copy(resolve), 'unavailable')
  testCopy.write.mock.mockImplementationOnce(async () => {
    throw new Error('Write failed')
  })
  assert.equal(await testCopy.copy(async () => group()), 'failed')
  assert.equal(
    await testCopy.copy(
      async () => group(),
      () => false,
    ),
    'failed',
  )
  assert.equal(testCopy.clipboard(), previous)
  assert.deepEqual(await readdir(testCopy.directory), staged)
  assert.deepEqual(await readFile(previous), Buffer.from(bytes))
})

test('an expired or oversized transfer cannot reach the clipboard', async (t) => {
  const testCopy = await fixture(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(bytes))
  const expired = { ...group(), expiresAt: new Date(0).toISOString() }
  const tooLarge = group()

  tooLarge.files[0].size = COPY_TRANSFER_MAX_BYTES + 1
  assert.equal(await testCopy.copy(async () => expired), 'unavailable')
  assert.equal(await testCopy.copy(async () => tooLarge), 'too-large')
  assert.equal(fetch.mock.callCount(), 0)

  const unmeasured = group()

  unmeasured.files[0].size = null
  fetch.mock.mockImplementationOnce(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(COPY_TRANSFER_MAX_BYTES + 1))
          },
        }),
      ),
  )
  assert.equal(await testCopy.copy(async () => unmeasured), 'too-large')
  assert.equal(testCopy.write.mock.callCount(), 0)
})

test('a slow copy cannot replace a more recently requested copy', async (t) => {
  const testCopy = await fixture(t)
  let notifyRead!: () => void
  let finishRead!: (response: Response) => void
  const entered = new Promise<void>((resolve) => {
    notifyRead = resolve
  })
  const finish = new Promise<Response>((resolve) => {
    finishRead = resolve
  })
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(bytes))

  fetch.mock.mockImplementationOnce(() => {
    notifyRead()

    return finish
  })
  const old = testCopy.copy(async () => group('older.pdf'))

  await entered
  assert.equal(await testCopy.copy(async () => group('recent.pdf')), 'copied')
  finishRead(new Response(bytes))
  assert.equal(await old, 'superseded')
  assert.equal(basename(testCopy.clipboard()), 'recent.pdf')
  assert.equal(testCopy.write.mock.callCount(), 1)
})

test('a slow document does not replace what the person copied while it was loading', async (t) => {
  const testCopy = await fixture(t)
  let notifyRead!: () => void
  let finishRead!: (response: Response) => void
  const entered = new Promise<void>((resolve) => {
    notifyRead = resolve
  })

  t.mock.method(globalThis, 'fetch', () => {
    notifyRead()

    return new Promise<Response>((resolve) => {
      finishRead = resolve
    })
  })
  const slow = testCopy.copy(async () => group())

  await entered
  testCopy.copyElsewhere('text copied afterwards')
  finishRead(new Response(bytes))
  assert.equal(await slow, 'clipboard-changed')
  assert.equal(testCopy.clipboard(), 'text copied afterwards')
  assert.equal(testCopy.write.mock.callCount(), 0)
  assert.deepEqual(await readdir(testCopy.directory), [])
})

test('signing out during access revalidation keeps the clipboard untouched', async (t) => {
  const testCopy = await fixture(t)
  const resolve = t.mock.fn(async () => group())

  t.mock.method(globalThis, 'fetch', async () => new Response(bytes))
  resolve.mock.mockImplementationOnce(async () => {
    testCopy.account.abort()

    return group()
  }, 1)
  assert.equal(await testCopy.copy(resolve), 'unavailable')
  assert.equal(testCopy.write.mock.callCount(), 0)
  assert.deepEqual(await readdir(testCopy.directory), [])
})

test('copies use safe single-path names and the file formats offered by each platform', () => {
  assert.equal(safeCopiedName('Proposta (São João).PDF'), 'Proposta (São João).PDF')
  assert.equal(safeCopiedName('../CON.pdf'), '_CON.pdf')
  assert.equal(safeCopiedName('CON:extrastream'), 'CONextrastream')
  assert.equal(safeCopiedName('..'), 'file')
  const long = safeCopiedName(`${'ç'.repeat(300)}.xlsx`)

  assert.equal(long.endsWith('.xlsx'), true)
  assert.ok(Buffer.byteLength(long) <= 255)
  const path = join(tmpdir(), 'Plano Á #.pdf')

  for (const platform of ['darwin', 'win32', 'linux'] as const) {
    const formats = copiedFileFormats(path, platform)
    const uri = formats['text/uri-list']

    assert.ok(uri.startsWith('file:'))
    assert.ok(uri.endsWith('Plano%20%C3%81%20%23.pdf'))
    assert.equal(Object.keys(formats).length, platform === 'linux' ? 2 : 1)
  }
  assert.equal(supportsTransferClipboard('darwin', {}), true)
  assert.equal(supportsTransferClipboard('win32', {}), true)
  assert.equal(supportsTransferClipboard('linux', { DISPLAY: ':0' }), true)
  assert.equal(
    supportsTransferClipboard('linux', { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' }),
    false,
  )
  assert.equal(supportsTransferClipboard('linux', {}), false)
  assert.equal(supportsTransferClipboard('darwin', { MEXERICA_COPY_TRANSFER_ENABLED: '0' }), false)
})

test('copies keep names that are already safe', () => {
  for (const name of [
    'impressão.prn',
    'dados.con',
    '.env',
    '.env.local',
    'র‍্যাব.txt',
    'হঠাত্‍.txt',
    'نامه‌ها.docx',
    'família 👨‍👩‍👧.pdf',
    'coração ❤️‍🔥.pdf',
    '本当？：最終版.pdf',
    'relatório .pdf',
    'backup.tar.gz',
    'Makefile',
  ])
    assert.equal(safeCopiedName(name), name.normalize('NFC'))
})

test('copies neutralize paths, reserved names and hidden extensions', () => {
  for (const [name, safe] of [
    ['../../../etc/passwd', 'etcpasswd'],
    ['..\\..\\.env', '.env'],
    ['/../segredo.pdf', 'segredo.pdf'],
    ['C:\\Windows\\x.dll', 'CWindowsx.dll'],
    ['a∕b／c＼d.pdf', 'abcd.pdf'],
    ['a\0b\nc.pdf', 'abc.pdf'],
    ['a<b>c:d"e|f?g*h.pdf', 'abcdefgh.pdf'],
    ['prn', '_prn'],
    ['Aux.tar.gz', '_Aux.tar.gz'],
    ['nul .txt', '_nul .txt'],
    ['COM¹.txt', '_COM¹.txt'],
    ['c\u200don.txt', '_con.txt'],
    ['LPT1\u200d.txt', '_LPT1.txt'],
    ['fatura\u202efdp.exe', 'faturafdp.exe'],
    ['fatura\u2066fdp\u2069\u200f.exe', 'faturafdp.exe'],
    ['fatura.p\u200ddf\u200b', 'fatura.pdf'],
    ['é\u200d\u200d\u200c.pdf', 'é\u200d.pdf'],
    ['nota.pdf. . ', 'nota.pdf'],
    ['...', 'file'],
    ['．．', 'file'],
    [' \u200d ', 'file'],
  ])
    assert.equal(safeCopiedName(name), safe)
  for (const name of [`${'👨‍👩‍👧'.repeat(60)}.pdf`, `a.${'ç'.repeat(300)}`, `.${'x'.repeat(300)}`]) {
    const safe = safeCopiedName(name)

    assert.ok(Buffer.byteLength(safe) <= 255)
    assert.equal(basename(safe), safe)
  }
})

test('startup cleanup only removes expired staging folders', async (t) => {
  const { root, directory } = await fixture(t)
  const managed = join(directory, 'copy-123abc')
  const recent = join(directory, 'copy-456def')
  const unrelated = join(directory, 'other')
  const original = join(root, 'proposal.pdf')
  const old = new Date(Date.now() - 2 * 60 * 60_000)
  const saved = new Date(Date.now() - 45 * 60_000)
  const timeout = t.mock.method(globalThis, 'setTimeout')

  await mkdir(managed, { recursive: true })
  await Promise.all([mkdir(recent), mkdir(unrelated), writeFile(original, bytes)])
  await Promise.all([utimes(managed, old, old), utimes(unrelated, old, old)])
  await utimes(recent, saved, saved)
  await removeStaleCopies(directory)
  assert.deepEqual((await readdir(directory)).sort(), ['copy-456def', 'other'])
  assert.deepEqual(await readFile(original), Buffer.from(bytes))
  const delays = timeout.mock.calls.map(({ arguments: [, delay] }) => delay)

  assert.ok(
    delays.some(
      (delay) => typeof delay === 'number' && delay > 14 * 60_000 && delay <= 15 * 60_000,
    ),
  )
})
