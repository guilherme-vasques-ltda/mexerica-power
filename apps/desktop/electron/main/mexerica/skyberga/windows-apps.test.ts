// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWindowsApps } from './windows-apps.ts'

const MENU = [
  { name: 'Bloco de Notas', id: 'notepad!App', file: 'notepad' },
  { name: 'Microsoft Edge', id: 'MSEdge', file: 'msedge' },
  { name: 'Configurações', id: 'windows.immersivecontrolpanel_cw5n1h2txyewy!x', file: '' },
  { name: 'Bitwarden', id: 'bw', file: 'bitwarden' },
  { name: 'Nubank', id: 'nu', file: 'nu' },
  { name: 'Mexerica', id: 'mx', file: 'mexerica' },
  { name: 'Notas', id: 'one', file: 'one' },
  { name: 'Notas', id: 'two', file: 'two' },
]

function start(protectedApps: string[] = []) {
  const runs: (readonly string[])[] = []
  const apps = createWindowsApps({
    protectedApps: () => protectedApps,
    run: async (args) => {
      runs.push(args)
      if (args[0] === '--running' && args[1] !== 'notepad') throw new Error('not running')

      return args[0] === '--apps' ? JSON.stringify(MENU) : ''
    },
  })

  return { apps, runs }
}

test('an app of the Start menu opens by the id the menu gave', async () => {
  const { apps, runs } = start()
  const app = await apps.resolve('bloco de notas')

  assert.ok(app && app !== 'ambiguous')
  assert.deepEqual([app.bundleId, app.sensitive, app.ownApp], ['notepad', false, false])
  assert.equal(await apps.running(app), true)
  await apps.open(app)
  assert.deepEqual(runs.at(-1), ['--open', 'notepad!App', 'notepad', 'Bloco de Notas'])
  assert.deepEqual(await apps.resolve('edge'), await apps.resolveBundle('msedge'))
})

test('two apps with one name, or none, open nothing', async () => {
  const { apps } = start()

  assert.equal(await apps.resolve('Notas'), 'ambiguous')
  assert.equal(await apps.resolve('Nada'), null)
})

test('settings, passwords, banks, protected apps and Mexerica never open', async () => {
  const { apps, runs } = start(['msedge'])

  for (const name of ['Configurações', 'Bitwarden', 'Nubank', 'Mexerica', 'Microsoft Edge']) {
    const app = await apps.resolve(name)

    assert.ok(app && app !== 'ambiguous')
    assert.ok(app.sensitive || app.ownApp, name)
    await assert.rejects(apps.open(app))
  }
  assert.ok(runs.every(([op]) => op === '--apps'))
})
