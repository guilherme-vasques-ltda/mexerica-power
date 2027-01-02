import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const moved: string[] = []
let locale = 'pt-BR'

mock.module('../../i18n.ts', { namedExports: { activeLocaleCode: () => locale } })
mock.module('./hud-window.ts', { namedExports: { HUD_URL: 'app://./pill.html' } })
mock.module('./slides-in.ts', {
  namedExports: { slidesIn: ({ name }: { name: string }) => void moved.push(`${name} slides in`) },
})
const real = process.platform

Object.defineProperty(process, 'platform', { value: 'darwin' })
const { createReadyWindow } = await import('./ready-window.ts')

Object.defineProperty(process, 'platform', { value: real })

function setup(wanted = () => true) {
  const made: ReturnType<typeof pill>[] = []
  const pill = (name: string) => {
    const frame = { url: 'app://./pill.html' }
    let gone = false
    let crash = () => {}

    return {
      name,
      crash: () => {
        gone = true
        crash()
      },
      ready: Promise.resolve(),
      comesUp: () => void moved.push(`${name} to the screen in use`),
      win: {
        webContents: { mainFrame: frame },
        once: (_: 'closed', lost: () => void) => {
          crash = lost
        },
        isDestroyed: () => gone,
        destroy: () => {
          gone = true
          moved.push(`${name} gone`)
        },
      },
    }
  }
  const ready = createReadyWindow(() => {
    made.push(pill(`pill ${String(made.length + 1)}`))

    return made.at(-1) as never
  }, wanted)
  const from = ({ win: { webContents } }: ReturnType<typeof pill>) =>
    ({ sender: webContents, senderFrame: webContents.mainFrame }) as never
  const settled = () => new Promise((done) => setImmediate(done))

  return { ready, made, from, settled, said: () => moved.splice(0) }
}

test('the pill of the next click is loaded with nothing open, and the click only shows it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ready, made, from, settled, said } = setup()

  assert.equal(made.length, 0, 'not while the app starts')
  t.mock.timers.tick(3000)
  assert.equal(made.length, 1)
  const first = made[0]!
  const asked = ready.answer({ type: 'context' })

  assert.ok(ready.of(from(first)))
  assert.equal(ready.answer({ type: 'close' }), null, 'nothing else is answered while it waits')
  assert.equal(ready.of({ ...(from(first) as object), senderFrame: null } as never), undefined)
  ready.show()
  ready.show()
  await settled()
  assert.deepEqual(said(), ['pill 1 to the screen in use', 'pill 1 slides in'])
  assert.equal(ready.take('chat'), first, 'the session takes the one on the screen')
  assert.equal(await asked, 'chat')
  assert.equal(ready.of(from(first)), undefined, 'and it waits no more')
  t.mock.timers.tick(60_000)
  assert.deepEqual(said(), [], 'nobody takes it off the session')
  assert.equal(made.length, 1)
})

test('a pill that was shown goes when no session opens, and another one waits', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ready, made, settled, said } = setup()

  ready.show()
  await settled()
  said()
  ready.giveUp()
  assert.deepEqual(said(), ['pill 1 gone'])
  ready.giveUp()
  t.mock.timers.tick(3000)
  assert.equal(made.length, 2)
  ready.show()
  await settled()
  said()
  t.mock.timers.tick(15_000)
  assert.deepEqual(said(), ['pill 2 gone'], 'also when the window that asked went away')
  t.mock.timers.tick(3000)
  assert.equal(made.length, 3, 'and the click after that one finds a pill waiting too')
})

test('a pill whose page died does not keep the next click from showing one', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ready, made, settled, said } = setup()

  ready.show()
  await settled()
  made[0]!.crash()
  said()
  ready.show()
  await settled()
  assert.deepEqual(said(), ['pill 2 to the screen in use', 'pill 2 slides in'])
})

test('a session that opens by itself has its pill, and one in another language is made again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { ready, made, said } = setup()

  assert.equal(ready.take('chat'), made[0], 'made on the spot when none waits')
  assert.deepEqual(said(), ['pill 1 to the screen in use'])
  ready.rest()
  t.mock.timers.tick(3000)
  locale = 'en'
  ready.take('chat')
  assert.deepEqual(said(), ['pill 2 gone', 'pill 3 to the screen in use'])
})

test('no pill waits with Skyberga off', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let on = true
  const { ready, made, said } = setup(() => on)

  t.mock.timers.tick(3000)
  on = false
  ready.rest()
  t.mock.timers.tick(3000)
  assert.deepEqual(said(), ['pill 1 gone'])
  ready.rest()
  t.mock.timers.tick(3000)
  assert.equal(made.length, 1)
})
