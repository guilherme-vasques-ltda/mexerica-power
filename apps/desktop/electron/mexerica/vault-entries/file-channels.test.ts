import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

mock.module('electron', {
  namedExports: { app: { isPackaged: true }, BrowserWindow: {}, dialog: {}, clipboard: {} },
})
mock.module('../../consent.ts', { namedExports: { requireMainProcessConsent: async () => true } })
mock.module('../../vault/vault.ts', {
  namedExports: {
    getItem: async () => '',
    devices: async () => [],
    enrolledKey: async () => null,
    fail: (message: string) => new Error(message),
  },
})
mock.module('../../account-request.ts', { namedExports: { signedIn: async () => ({}) } })
mock.module('../../atlas/client.ts', { namedExports: { call: async () => null } })

const { vaultFileChannels, picked } = await import('./file-channels.ts')
const { FileRefused } = await import('./files.ts')

const EV = { sender: { id: 7 } }
const REF = { object: 'o1', name: 'rg.png', mime: 'image/png', size: 10, key: 'k' }

function setup({
  path = '/home/x/rg.png' as string | null,
  agree = true,
  refuse = false,
  allow = true,
  handOver = true,
} = {}) {
  const asked: [number, string, string][] = []
  const opened: string[] = []
  const written: [string, Buffer][] = []
  const channels = vaultFileChannels({
    client: {
      attach: async (name: string) => {
        if (refuse) throw new FileRefused('unsupported')

        return { ...REF, name }
      },
      read: async () => ({ entry: { title: 'RG' } }),
      fileOf: async () => {
        opened.push('file')

        return { name: 'rg.png', bytes: Buffer.from('plain') }
      },
    } as never,
    choose: async () => path,
    saveTo: async (name) => (agree ? `/home/x/Downloads/${name}` : null),
    read: async () => Buffer.from('bytes'),
    write: async (p, bytes) => void written.push([p, bytes]),
    confirm: async (sender, kind, title) => {
      asked.push([sender, kind, title])
      if (!allow) throw new Error('mexerica-vault-confirm-declined')

      return async () => {
        if (!handOver) throw new Error('mexerica-vault-confirm-declined')
      }
    },
  })

  return { channels, written, asked, opened }
}

test('picking a file hands the window a token and the name, never the key or bytes', async () => {
  const result = await setup().channels['vaultEntries:pickFile']()

  assert.ok(result && 'token' in result)
  assert.deepEqual(
    { ...result, token: 'T' },
    { token: 'T', name: 'rg.png', mime: 'image/png', size: 10 },
  )
  assert.ok(!JSON.stringify(result).includes('"key"'))
  // The token is good once, for the save that uses it.
  assert.deepEqual(picked.take(result.token), REF)
  assert.equal(picked.take(result.token), undefined)
})

test('a cancelled pick is nothing, and a refused file says why', async () => {
  assert.equal(await setup({ path: null }).channels['vaultEntries:pickFile'](), null)
  assert.deepEqual(await setup({ refuse: true }).channels['vaultEntries:pickFile'](), {
    refused: 'unsupported',
  })
})

test('a copy is written only when the person agrees', async () => {
  const declined = setup({ agree: false })

  assert.equal(await declined.channels['vaultEntries:saveFileCopy'](EV as never, 'e1'), false)
  assert.deepEqual(declined.written, [])
  const agreed = setup()

  assert.equal(await agreed.channels['vaultEntries:saveFileCopy'](EV as never, 'e1'), true)
  assert.deepEqual(agreed.written, [['/home/x/Downloads/rg.png', Buffer.from('plain')]])
})

test('saving a copy asks first; a refusal opens no file and writes nothing', async () => {
  const no = setup({ allow: false })

  await assert.rejects(no.channels['vaultEntries:saveFileCopy'](EV as never, 'e1'), /declined/)
  assert.deepEqual(no.opened, [])
  assert.deepEqual(no.written, [])
  const yes = setup()

  assert.equal(await yes.channels['vaultEntries:saveFileCopy'](EV as never, 'e1'), true)
  assert.deepEqual(yes.asked, [[7, 'copy', 'RG']])
})

test('a picked token unused for an hour is gone', () => {
  const token = picked.add(REF, 0)

  assert.equal(picked.take(token, 60 * 60_000 + 1), undefined)
  const fresh = picked.add(REF, 1000)

  assert.deepEqual(picked.take(fresh, 2000), REF)
})

test('a yes that no longer holds after the save dialog writes nothing', async () => {
  const late = setup({ handOver: false })

  await assert.rejects(late.channels['vaultEntries:saveFileCopy'](EV as never, 'e1'), /declined/)
  assert.deepEqual(late.written, [])
})
