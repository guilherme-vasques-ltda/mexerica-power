import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('creating, switching, signing out and revoking accounts never access Nuphos keychain entries', async (t) => {
  const api = 'https://api.example.test'
  const dir = await mkdtemp(join(tmpdir(), 'mexerica-credentials-'))

  t.after(() => rm(dir, { force: true, recursive: true }))
  Object.defineProperty(process.versions, 'electron', { value: '45.0', configurable: true })
  t.after(() => Reflect.deleteProperty(process.versions, 'electron'))

  const oldService = 'ai.nuphos.desktop.session'
  const oldKey = `${oldService}/first@${api}`
  const items = new Map([[oldKey, 'sentinel']])
  const services = new Set<string>()

  t.mock.module('@napi-rs/keyring', {
    namedExports: {
      AsyncEntry: class {
        key: string

        constructor(service: string, account: string) {
          services.add(service)
          this.key = `${service}/${account}`
        }

        getPassword() {
          return items.get(this.key) ?? null
        }

        setPassword(value: string) {
          items.set(this.key, value)
        }

        deletePassword() {
          items.delete(this.key)
        }
      },
    },
  })

  const { configFile } = await import('../auth/config.ts')
  const { keychainStore } = await import('../auth/token-store.ts')
  const config = configFile({
    path: join(dir, 'desktop.yaml'),
    store: keychainStore,
    secure: () => true,
    apiUrl: () => api,
    onAccount: () => {},
    saveBackend: () => {},
  })
  const user = (id: string) => ({ id, name: id, username: id, email: `${id}@example.test` })

  await config.write({ api, token: 'synthetic-a', userInfo: user('first') })
  await config.write({ api, token: 'synthetic-b', userInfo: user('second') })
  await config.switchTo(`first@${api}`)
  assert.equal((await config.read()).token, 'synthetic-a')
  assert.equal((await config.signOut())?.token, 'synthetic-a')
  assert.equal((await config.forgetAccount(`second@${api}`))?.token, 'synthetic-b')
  assert.deepEqual([...services], ['computer.mexerica.desktop.session'])
  assert.deepEqual([...items], [[oldKey, 'sentinel']])
})
