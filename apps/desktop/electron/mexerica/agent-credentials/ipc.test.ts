import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = (file: string) => readFileSync(path.join(here, file), 'utf8')

describe('what the app can ask of the credential counter', () => {
  it('has channels that save, switch, remove and list, none that gives a value back', () => {
    const channels = source('channels.ts')
    const preload = source('preload.ts')
    const names = [...channels.matchAll(/'mexerica:(agentCredentials\w+)'/gu)].map((m) => m[1])

    assert.deepEqual(names.sort(), [
      'agentCredentialsList',
      'agentCredentialsRemove',
      'agentCredentialsSave',
      'agentCredentialsSetActive',
    ])
    assert.ok(!/readBound\(/u.test(channels), 'a channel never reads the value')
    assert.ok(!/broker|grantAgent/u.test(channels), 'a channel never reaches the counter')
    assert.ok(
      !/\b(get|read|raw|reveal|copy|export)\w*\s*[:(]/iu.test(
        preload.replace(/ipcRenderer\.invoke/gu, ''),
      ),
    )
  })

  it('reads the value only inside the counter', () => {
    const readers = ['broker.ts', 'channels.ts', 'launch.ts', 'preload.ts', 'mask.ts'].filter(
      (file) => /readBound\(/u.test(source(file)),
    )

    assert.deepEqual(readers, ['broker.ts'])
  })

  it('takes the account from the session, never from what the window sends', () => {
    const channels = source('channels.ts')

    assert.ok(!/scope|userId|account/iu.test(channels))
    assert.ok(source('scope.ts').includes('session.userId'))
  })

  it('answers only the app window', () => {
    assert.ok(source('channels.ts').includes('appWindow(event)'))
  })
})
