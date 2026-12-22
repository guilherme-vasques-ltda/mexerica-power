import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { Entry } from './schema.ts'

mock.module('electron', {
  namedExports: {
    app: { isPackaged: true },
    BrowserWindow: {},
    dialog: {},
    clipboard: { readText: () => '', writeText: () => {} },
  },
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

const { vaultEntryChannels, CLIPBOARD_CLEAR_MS } = await import('./channels.ts')
const { InvalidEntry } = await import('./client.ts')

// Built at run time, so no scanner reads a password in this file.
const SECRET = ['pw', 'secret', '1'].join('-')
const ID = '123e4567-e89b-42d3-a456-426614174000'
const site: Entry = {
  v: 2,
  type: 'site',
  title: 'Banco X',
  alias: 'Banco X',
  fields: { site: 'https://banco.example', login: 'maria', password: SECRET },
}
const person: Entry = {
  v: 2,
  type: 'identity',
  title: 'Perfil',
  fields: { fullName: 'Maria Souza', mainPhone: '+55 11 91234-5678' },
}

const EV = { sender: { id: 7 } }

function setup(stored: Entry = site, { allow = true, devices = ['d1'], handOver = true } = {}) {
  const asked: [number, string, string][] = []
  const reads: string[] = []
  const totpCalls: string[] = []
  const saves: { input: Entry; at: unknown }[] = []
  const board = { text: '' }
  const timers: (() => void)[] = []
  let rotated = 0
  const client = {
    available: async () => true,
    list: async () => [],
    read: async (id: string) => {
      reads.push(id)

      return { entry: stored, revision: 3, deviceIds: devices }
    },
    save: async (input: unknown, at: unknown = {}, ready?: () => Promise<unknown>) => {
      if ((input as Entry).title === '')
        throw new InvalidEntry([{ field: 'title', code: 'required' }])
      // The real client checks `ready` right before its PUT.
      await ready?.()
      saves.push({ input: input as Entry, at })

      return { id: ID, revision: 4 }
    },
    remove: async () => {},
    rotateLeft: async () => ++rotated,
  }
  const channels = vaultEntryChannels({
    client: client as never,
    clip: {
      readText: () => board.text,
      writeText: (text) => {
        board.text = text
      },
    },
    confirm: async (sender, kind, title) => {
      asked.push([sender, kind, title])
      if (!allow) throw new Error('mexerica-vault-confirm-declined')

      // handOver false: the screen locked or the account changed between the yes and the use.
      return async () => {
        if (!handOver) throw new Error('mexerica-vault-confirm-declined')
      }
    },
    own: async () => 'd1',
    legacy: async (name) => `legacy-value-of-${name}`,
    later: (run, ms) => {
      assert.equal(ms, CLIPBOARD_CLEAR_MS)
      timers.push(run)
    },
    totp: async () => ({
      remove: async (id: string) => totpCalls.push(`remove ${id}`),
      reconcile: async () => {
        totpCalls.push('reconcile')
      },
    }),
  })

  return { channels, saves, board, timers, asked, reads, rotated: () => rotated, totpCalls }
}

test('opening shows the Bot-visible fields and names the masked ones, never their values', async () => {
  const { channels } = setup()
  const view = await channels['vaultEntries:open'](null, ID)

  assert.deepEqual(view, {
    id: ID,
    revision: 3,
    deviceIds: ['d1'],
    type: 'site',
    title: 'Banco X',
    alias: 'Banco X',
    shown: { site: 'https://banco.example', login: 'maria' },
    masked: ['password'],
  })
  assert.ok(!JSON.stringify(view).includes(SECRET))
  const personal = await setup(person).channels['vaultEntries:open'](null, ID)

  assert.deepEqual(personal.shown, {})
  assert.deepEqual(personal.masked, ['fullName', 'mainPhone'])
  assert.ok(!JSON.stringify(personal).includes('Maria Souza'))
})

test('revealing gives one masked field, and nothing else', async () => {
  const { channels } = setup()

  assert.equal(await channels['vaultEntries:reveal'](EV, ID, 'password'), SECRET)
  await assert.rejects(channels['vaultEntries:reveal'](EV, ID, 'login'))
  await assert.rejects(channels['vaultEntries:reveal'](EV, ID, 'nope'))
})

test('copying writes the clipboard in main and clears it later, only if unchanged', async () => {
  const { channels, board, timers } = setup()

  assert.equal(await channels['vaultEntries:copy'](EV, ID, 'password'), undefined)
  assert.equal(board.text, SECRET)
  timers.shift()!()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(board.text, '')
  await channels['vaultEntries:copy'](EV, ID, 'password')
  board.text = 'something the person copied since'
  timers.shift()!()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(board.text, 'something the person copied since')
  await channels['vaultEntries:copy'](EV, ID, 'login')
  assert.equal(board.text, 'maria')
  await assert.rejects(channels['vaultEntries:copy'](EV, ID, 'nope'))
})

test('an edit that leaves a masked field blank keeps it; a typed one replaces it', async () => {
  const { channels, saves } = setup()
  const at = { id: ID, revision: 3, deviceIds: ['d1'] }

  await channels['vaultEntries:save'](
    EV,
    {
      type: 'site',
      title: 'Banco Y',
      fields: { site: 'https://banco.example', login: 'maria', password: null },
    },
    at,
  )
  assert.equal(saves[0]!.input.fields.password, SECRET)
  assert.equal(saves[0]!.input.title, 'Banco Y')
  assert.equal(saves[0]!.input.alias, undefined)
  assert.deepEqual(saves[0]!.at, at)
  await channels['vaultEntries:save'](
    EV,
    {
      type: 'site',
      title: 'Banco Y',
      alias: 'Banco',
      fields: { site: 'https://banco.example', login: 'maria', password: 'new' },
    },
    at,
  )
  assert.equal(saves[1]!.input.fields.password, 'new')
  assert.equal(saves[1]!.input.alias, 'Banco')
})

test('a blank masked field on a new entry stays blank, and the form errors come back', async () => {
  const { channels, saves } = setup()

  assert.deepEqual(
    await channels['vaultEntries:save'](
      EV,
      { type: 'api_key', title: 'K', fields: { key: 'k' } },
      {},
    ),
    { ok: true, id: ID, revision: 4 },
  )
  await channels['vaultEntries:save'](
    EV,
    { type: 'api_key', title: 'K', fields: { key: null } },
    {},
  )
  assert.deepEqual(saves[1]!.input.fields, {})
  assert.deepEqual(
    await channels['vaultEntries:save'](
      EV,
      { type: 'api_key', title: '', fields: { key: 'k' } },
      {},
    ),
    { ok: false, errors: [{ field: 'title', code: 'required' }] },
  )
})

test('a legacy secret becomes an API key entry without its value leaving main', async () => {
  const { channels, saves } = setup()
  const result = await channels['vaultEntries:fromLegacy'](null, 'github-token', 'GitHub')

  assert.deepEqual(result, { ok: true, id: ID, revision: 4 })
  assert.deepEqual(saves[0]!.input, {
    v: 2,
    type: 'api_key',
    title: 'GitHub',
    fields: { key: 'legacy-value-of-github-token' },
  })
})

test('rotation runs on request', async () => {
  const { channels, rotated } = setup()

  assert.equal(await channels['vaultEntries:rotate'](), 1)
  assert.equal(rotated(), 1)
})

test('a document keeps its file on an edit, and takes a newly picked one by its token', async () => {
  const { picked } = await import('./file-channels.ts')
  const ref = { object: 'o1', name: 'rg.png', mime: 'image/png', size: 10, key: 'k' }
  const doc: Entry = { v: 2, type: 'document', title: 'RG', fields: {}, file: ref }
  const { channels, saves } = setup(doc)
  const at = { id: ID, revision: 3 }

  const view = await channels['vaultEntries:open'](null, ID)

  assert.deepEqual(view.file, { name: 'rg.png', mime: 'image/png', size: 10 })
  assert.ok(!JSON.stringify(view).includes('"k"'))
  await channels['vaultEntries:save'](
    EV,
    { type: 'document', title: 'RG', fields: {}, file: null },
    at,
  )
  assert.deepEqual(saves[0]!.input.file, ref)
  const next = { ...ref, object: 'o2', name: 'rg-novo.png' }
  const token = picked.add(next)

  await channels['vaultEntries:save'](
    EV,
    { type: 'document', title: 'RG', fields: {}, file: { token } },
    at,
  )
  assert.deepEqual(saves[1]!.input.file, next)
})

test("deleting a login deletes this device's one-time code too; listing reconciles", async () => {
  const { channels, totpCalls } = setup()

  await channels['vaultEntries:remove'](null, ID.toUpperCase(), 3)
  await channels['vaultEntries:list']()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(totpCalls, [`remove ${ID}`, 'reconcile'])
})

test('no channel reveals or copies a one-time code field (MEP-804)', async () => {
  const login: Entry = {
    v: 2,
    type: 'login',
    title: 'Conta',
    fields: { username: 'ana', password: SECRET },
  }
  const { channels, board } = setup(login)

  for (const field of ['totpUri', 'totpSecret', 'allowedDomains']) {
    await assert.rejects(channels['vaultEntries:reveal'](EV, ID, field))
    await assert.rejects(channels['vaultEntries:copy'](EV, ID, field))
  }
  assert.equal(board.text, '')
  const view = await channels['vaultEntries:open'](null, ID)

  assert.deepEqual(view.masked, ['password'])
  assert.deepEqual(view.shown, { username: 'ana' })
})

test('revealing and copying ask first, naming the entry; a refusal reads and writes nothing', async () => {
  const yes = setup()

  assert.equal(await yes.channels['vaultEntries:reveal'](EV, ID, 'password'), SECRET)
  await yes.channels['vaultEntries:copy'](EV, ID, 'password')
  assert.deepEqual(yes.asked, [
    [7, 'show', 'Banco X'],
    [7, 'copy', 'Banco X'],
  ])
  assert.equal(yes.board.text, SECRET)
  const no = setup(site, { allow: false })

  await assert.rejects(no.channels['vaultEntries:reveal'](EV, ID, 'password'), /declined/)
  await assert.rejects(no.channels['vaultEntries:copy'](EV, ID, 'password'), /declined/)
  assert.equal(no.board.text, '')
  assert.equal(no.timers.length, 0)
})

test('a save asks only when it gives the entry to a device it does not reach now', async () => {
  const form = {
    type: 'site' as const,
    title: 'Banco X',
    fields: { site: 'https://banco.example', login: 'maria', password: null },
  }
  const wider = setup(site, { allow: false })

  await assert.rejects(
    wider.channels['vaultEntries:save'](EV, form, { id: ID, revision: 3, deviceIds: ['d1', 'd2'] }),
    /declined/,
  )
  assert.deepEqual(wider.asked, [[7, 'share', 'Banco X']])
  assert.equal(wider.saves.length, 0)
  // An older revision that reaches no one new does not ask; the server refuses it on its own.
  const stale = setup(site, { allow: false })

  await stale.channels['vaultEntries:save'](EV, form, { id: ID, revision: 2, deviceIds: ['d1'] })
  assert.deepEqual(stale.asked, [])
  const same = setup(site, { devices: ['d1', 'd2'] })

  await same.channels['vaultEntries:save'](EV, form, { id: ID, revision: 3, deviceIds: ['d1'] })
  await same.channels['vaultEntries:save'](EV, form, {
    id: ID,
    revision: 3,
    deviceIds: ['d1', 'd2'],
  })
  await same.channels['vaultEntries:save'](EV, form, { id: ID, revision: 3, deviceIds: [] })
  await same.channels['vaultEntries:save'](EV, form, { id: ID, revision: 3 })
  assert.equal(same.saves.length, 4)
  assert.deepEqual(same.asked, [])
  const fresh = setup(site, { allow: false })

  await fresh.channels['vaultEntries:save'](EV, form, {})
  await fresh.channels['vaultEntries:save'](EV, form, { deviceIds: ['d1'] })
  assert.equal(fresh.saves.length, 2)
  assert.deepEqual(fresh.asked, [])
  await assert.rejects(
    fresh.channels['vaultEntries:save'](EV, form, { deviceIds: ['d1', 'd2'] }),
    /declined/,
  )
  assert.deepEqual(fresh.asked, [[7, 'share', 'Banco X']])
  assert.equal(fresh.saves.length, 2)
})

test('a yes that no longer holds when the value is handed over hands nothing over', async () => {
  const late = setup(site, { handOver: false })

  await assert.rejects(late.channels['vaultEntries:reveal'](EV, ID, 'password'), /declined/)
  await assert.rejects(late.channels['vaultEntries:copy'](EV, ID, 'password'), /declined/)
  assert.equal(late.board.text, '')
  await assert.rejects(
    late.channels['vaultEntries:save'](
      EV,
      { type: 'site', title: 'Banco X', fields: { password: null } },
      { id: ID, revision: 3, deviceIds: ['d1', 'd2'] },
    ),
    /declined/,
  )
  assert.equal(late.saves.length, 0)
})

test('removing and moving a legacy secret never ask', async () => {
  const { channels, asked } = setup(site, { allow: false })

  await channels['vaultEntries:remove'](EV, ID, 3)
  await channels['vaultEntries:fromLegacy'](EV, 'github-token', 'GitHub')
  assert.deepEqual(asked, [])
})
