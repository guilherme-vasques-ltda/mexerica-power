import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { MenuActs, MenuNow } from './menu-bar.ts'

let bar: { now: () => MenuNow | null; acts: MenuActs } | undefined

mock.module('./menu-bar.ts', {
  namedExports: {
    createMenuBar: (now: () => MenuNow | null, acts: MenuActs) => {
      bar = { now, acts }

      return { refresh: () => {}, dispose: () => {} }
    },
  },
})
const { createMenuHost } = await import('./menu-host.ts')

function setup({ window = true, quick = true } = {}) {
  const did: string[] = []
  const facts = { on: true, grant: false, shown: true }
  const win = (name: string) =>
    ({ webContents: { mainFrame: { send: () => void did.push(`${name} nudged`) } } }) as never
  const core = {
    account: () => 'me',
    active: () => null,
    controller: { grant: () => (facts.grant ? {} : null) },
    on: () => facts.on,
    prefs: { menuBar: () => facts.shown, planningPreference: () => 'fast' },
    stop: () => did.push('stop'),
    values: () => ({
      enabled: true,
      shortcuts: { focusHud: 'mod+ctrl+k' },
      quick: { enabled: quick, voiceLocal: true, voiceContinuous: true },
    }),
  }
  const ready = { show: () => did.push('pill shown') }
  const host = createMenuHost(core as never, { voice: () => undefined, ready } as never, {
    windows: {
      last: () => (window ? win('last') : null),
      show: () => {
        did.push('app shown')

        return win('shown')
      },
    },
    change: async (patch) => void did.push(JSON.stringify(patch)),
    focus: () => did.push('keyboard'),
  })

  return { host, facts, acts: bar!.acts, now: bar!.now, said: () => did.splice(0) }
}

test('the shortcut opens Skyberga from the last window, and the pill is ready to write', () => {
  const { host, facts, said } = setup()

  host.open()
  assert.deepEqual(said(), ['pill shown', 'last nudged'], 'the app stays where it was')
  assert.equal(host.asked(), 'open')
  assert.equal(host.asked(), null, 'said once')
  facts.grant = true
  host.opened()
  host.opened()
  assert.deepEqual(said(), ['keyboard'])
  host.open()
  assert.deepEqual(said(), ['keyboard'], 'with it open, the keys go to it')
})

test('when nothing opens, the app comes forward to say why', () => {
  const { host, said } = setup()

  host.refused()
  assert.deepEqual(said(), [], 'a click in the app is not its business')
  host.open()
  said()
  host.refused()
  host.opened()
  assert.deepEqual(said(), ['app shown'])
})

test('with no window left the app opens one, and Settings always shows it', () => {
  const { host, acts, said } = setup({ window: false })

  host.open()
  assert.deepEqual(said(), ['pill shown', 'app shown', 'shown nudged'])
  acts.settings()
  assert.equal(host.asked(), 'settings')
})

test('the menu says what is saved, changes it, and is not there while off or hidden', () => {
  const { acts, facts, now, said } = setup()

  assert.deepEqual(now(), {
    state: null,
    shortcut: 'CommandOrControl+Control+k',
    listens: true,
    ai: undefined,
  })
  facts.grant = true
  assert.equal(now()?.state, 'ready')
  acts.listen(true)
  acts.hide()
  acts.quit()
  assert.deepEqual(said(), [
    '{"quick":{"voiceLocal":true,"voiceContinuous":true}}',
    '{"menuBar":false}',
    '{"enabled":false}',
  ])
  facts.shown = false
  assert.equal(now(), null)
  Object.assign(facts, { shown: true, on: false })
  assert.equal(now(), null)
})

test('with everything quick turned off before, listening comes back alone', () => {
  const { acts, said } = setup({ quick: false })

  acts.listen(true)
  const { quick } = JSON.parse(said()[0]!) as { quick: Record<string, unknown> }
  const on = Object.keys(quick).filter((key) => quick[key] === true)

  assert.deepEqual(on.sort(), ['enabled', 'voiceContinuous', 'voiceLocal'])
  assert.equal(quick.ink, false)
})
