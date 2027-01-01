// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { forgetErased } from './erased.ts'
import { createSavedStore } from './store.ts'

const API = 'https://hub.test'
const GONE = `${API}#${'a'.repeat(24)}`
const LEFT = `${API}#${'b'.repeat(24)}`
const HERE = `${API}#${'c'.repeat(24)}`
const saved = (name: string) => [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name,
    steps: [{ action: 'open_app' as const, app: 'Mail' }],
  },
]

test('the requests of a deleted account go, and those of one signed out stay', async () => {
  const root = await mkdtemp(join(tmpdir(), 'erased-'))
  const store = createSavedStore(root, () => ({
    seal: (text) => Buffer.from(text).reverse(),
    open: (bytes) => Buffer.from(bytes).reverse().toString(),
  }))
  const asked: string[] = []
  let answer: () => Response = () => Response.json({ erased: true })
  const forget = () =>
    forgetErased({
      store,
      signedIn: async ({ userId }) => HERE.endsWith(userId),
      async get(url) {
        asked.push(url)

        return url.includes('a'.repeat(24)) ? answer() : Response.json({ erased: false })
      },
    })

  for (const account of [GONE, LEFT, HERE]) await store.change(account, () => saved('bom dia'))
  await writeFile(join(root, 'f'.repeat(64)), 'cut')
  const cut = `${createHash('sha256').update(GONE).digest('hex')}.${'1'.repeat(8)}`

  await writeFile(join(root, cut), 'half written')

  for (const unsure of [
    () => new Response('gone', { status: 404 }),
    () => Response.json({ error: { code: 'unauthorized' } }, { status: 401 }),
    () => new Response('<html>'),
    () => Response.json({ erased: 'true' }),
    () => {
      throw new Error('offline')
    },
  ]) {
    answer = unsure
    await forget()
    assert.equal((await store.read(GONE)).list.length, 1)
  }
  answer = () => Response.json({ erased: true })
  asked.length = 0
  await forget()
  assert.deepEqual((await store.read(GONE)).list, [])
  for (const account of [LEFT, HERE]) assert.equal((await store.read(account)).list.length, 1)
  assert.equal((await readdir(root)).length, 3)
  assert.deepEqual(asked.sort(), [
    `${API}/auth/account-erased/${'a'.repeat(24)}`,
    `${API}/auth/account-erased/${'b'.repeat(24)}`,
  ])
  await rm(root, { recursive: true, force: true })
})
