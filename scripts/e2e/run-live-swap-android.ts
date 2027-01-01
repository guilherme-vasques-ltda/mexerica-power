// The Android app of a release while the server is swapped behind the local proxy (MEP-2656).
// E2E_APK: a debug build of that release with nuphosDebugApiBaseUrl=http://127.0.0.1:18080. A phone
// or emulator must be connected to adb. It is driven from outside, as a person's hands would.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { client } from './binding-access-scenarios.ts'
import { BOT, prepareBot, runSwaps } from './live-swap-app.ts'
import { artifacts, stopAll } from './processes.ts'
import { startStack } from './stack.ts'
import { sleep } from './swap-steps.ts'

const APP = 'computer.mexerica.android'
const apk = process.env.E2E_APK
const adb = (...args: string[]) =>
  execFileSync('adb', args, { encoding: 'buffer', maxBuffer: 64e6, timeout: 60_000 })
const shell = (command: string) => adb('shell', command).toString()
const shot = async (name: string) =>
  writeFileSync(join(artifacts, `${name}.png`), adb('exec-out', 'screencap', '-p'))

type Node = { text: string; className: string; enabled: boolean; x: number; y: number }

function screen(): Node[] {
  let xml: string

  try {
    xml = adb('exec-out', 'uiautomator dump /dev/tty').toString()
  } catch {
    return []
  }
  const unescape = (value: string) =>
    value
      .replaceAll('&quot;', '"')
      .replaceAll('&apos;', "'")
      .replaceAll('&#10;', '\n')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')

  return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
    const value = (name: string) => unescape(new RegExp(` ${name}="([^"]*)"`).exec(node)?.[1] ?? '')
    const [left, top, right, bottom] = (value('bounds').match(/\d+/g) ?? []).map(Number)

    return {
      text: value('text') || value('content-desc'),
      className: value('class'),
      enabled: value('enabled') === 'true',
      x: Math.round(((left ?? 0) + (right ?? 0)) / 2),
      y: Math.round(((top ?? 0) + (bottom ?? 0)) / 2),
    }
  })
}
const press = ({ x, y }: Node) => shell(`input tap ${String(x)} ${String(y)}`)
const find = (match: RegExp) => screen().find((node) => node.enabled && match.test(node.text))
const field = () => screen().find((node) => node.className === 'android.widget.EditText')
// In pieces: the field loses letters that come all at once.
const type = (text: string) =>
  shell(
    (text.match(/.{1,3}/g) ?? [])
      .map((piece) => `input text '${piece.replaceAll(' ', '%s')}'`)
      .join('; '),
  )

async function wait<T>(what: string, look: () => T | undefined, ms = 60_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(500)) {
    const found = look()

    if (found) return found
  }
  await shot('stuck')
  throw new Error(
    `Waited for ${what}; on screen: ${screen()
      .map((n) => n.text)
      .filter(Boolean)
      .join(' | ')}`,
  )
}
const tap = async (match: RegExp, ms?: number) =>
  press(await wait(String(match), () => find(match), ms))

/** The keyboard moves the page as it opens, so the text goes in once it is up. */
async function write(what: string, text: string) {
  press(await wait(what, field))
  await sleep(1_500)
  // Fast key events can lose a letter: read it back, as a person would, before sending.
  for (let attempt = 0; attempt < 8; attempt++) {
    type(text)
    await sleep(500)
    const typed = field()?.text ?? ''

    if (typed === text) return
    shell('input keyevent KEYCODE_MOVE_END')
    shell(`input keyevent ${'KEYCODE_DEL '.repeat(typed.length + 5)}`)
    await sleep(300)
  }
  throw new Error(`Could not type into ${what}`)
}

if (!apk) throw new Error('Set E2E_APK')
let failed: boolean

try {
  const stack = await startStack({ redis: true, proxy: true })
  const api = client(stack.apiUrl, stack.token)
  const { version } = (await api('GET', '/auth/legal-consent')).body as { version: string }
  const accepted = { version, accepted: true }

  await api('PUT', '/auth/legal-consent', { terms: accepted, privacy: accepted })
  await api('PUT', '/auth/ai-consent', { version: '2026-11-23', accepted: true })
  const sessionId = await prepareBot(stack)

  adb('reverse', 'tcp:18080', `tcp:${new URL(stack.apiUrl).port}`)
  try {
    adb('uninstall', APP)
  } catch {
    // Not installed yet.
  }
  shell('pm disable-user --user 0 com.google.android.inputmethod.latin')
  adb('install', '-g', apk)
  // By name: a debug build also has the leak checker's launcher icon.
  shell(`am start -W -n ${APP}/ai.nuphos.android.MainActivity`)
  await sleep(6_000)
  await shot('first')
  if (process.env.E2E_LOOK) {
    console.log(
      JSON.stringify(
        screen().filter((n) => n.text),
        null,
        1,
      ),
    )
    await sleep(Number(process.env.E2E_LOOK))
  }
  await write('the email field', stack.email)
  await tap(/^Continue|^Send code|^Next/i)
  await wait('the code screen', () => find(/code/i))
  await sleep(1_500)
  // The sixth digit submits, so this field is gone before it can be read back.
  press(await wait('the code field', field))
  await sleep(1_500)
  type(stack.signInCode(stack.email) ?? '')
  // The app's own first-use notices come before the list.
  await wait(
    'the conversation',
    () => {
      const notice = find(/^(OK|Not now|Skip|Got it|Maybe later)$/)

      if (notice) press(notice)
      else if (find(new RegExp(`^Message ${BOT}`))) return true
      else {
        const row = find(new RegExp(`^${BOT}`))

        if (row) press(row)
      }

      return undefined
    },
    120_000,
  )
  failed = !(await runSwaps(stack, sessionId, {
    shot,
    count: async (text) => screen().filter((node) => node.text.includes(text)).length,
    approve: async () => {
      // This app shows an Agent's approval on its job, not in the conversation.
      const inChat = () => find(new RegExp(`^Message ${BOT}`))
      let button = find(/^Approve once$/)

      if (!button && inChat()) {
        press(await wait('the header', () => find(new RegExp(`^${BOT}$`))))
        await tap(/^(Job|Task)$/)
      }
      for (let look = 0; !button && look < 20; look++) {
        await sleep(500)
        button = find(/^Approve once$/)
      }
      if (button) press(button)
      await sleep(1_500)
      if (!button || !find(/^Approve once$/))
        await wait('the conversation again', () => {
          if (inChat()) return true
          shell('input keyevent KEYCODE_BACK')

          return undefined
        })

      return Boolean(button)
    },
    send: async (text, marker) => {
      await write('the message field', text)
      for (let resent = 0; resent < 20; resent++) {
        await tap(/^Send$/, 90_000)
        await sleep(1_500)
        if (!field()?.text.includes(marker)) return resent
        await shot(`refused-${marker.slice(-3)}`)
      }
      throw new Error(`${marker} never left the field`)
    },
  }))
} catch (error) {
  failed = true
  console.error(error)
} finally {
  await shot('last').catch(() => undefined)
  await stopAll()
}
process.exit(failed ? 1 : 0)
