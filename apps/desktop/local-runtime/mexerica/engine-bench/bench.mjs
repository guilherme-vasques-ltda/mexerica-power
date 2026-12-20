// The bench's steps against a running driver: 1 2 × 7 = in a calculator kept in the background.
import { setTimeout as sleep } from 'node:timers/promises'

import { extract } from './mcp-client.mjs'
import {
  cursorFrom,
  deniedPermission,
  frontCheck,
  frontmostFrom,
  pointerCheck,
  resultCheck,
  treeStrings,
  windowFrom,
} from './verdict.mjs'

/** The bench could not run, so it proves nothing either way (exit 2). */
export class CannotRun extends Error {}

export const REQUIRED_TOOLS = [
  'check_permissions',
  'get_cursor_position',
  'list_apps',
  'launch_app',
  'list_windows',
  'get_window_state',
  'type_text',
  'press_key',
  'kill_app',
]

export const CALCULATOR = {
  darwin: { bundle_id: 'com.apple.calculator' },
  win32: { aumid: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' },
  linux: { name: 'gnome-calculator' },
}

/** One driver call per key, in background mode. `*` is the calculator's ×. */
export const ACTIONS = [
  { action: '1', tool: 'type_text', arg: { text: '1' } },
  { action: '2', tool: 'type_text', arg: { text: '2' } },
  { action: '×', tool: 'type_text', arg: { text: '*' } },
  { action: '7', tool: 'type_text', arg: { text: '7' } },
  { action: '=', tool: 'press_key', arg: { key: 'return' } },
]

async function call(client, name, args, timeoutMs) {
  return extract(await client.callTool(name, args, timeoutMs))
}

async function frontmost(client, platform) {
  if (platform === 'linux') return undefined
  const apps = await call(client, 'list_apps', {})
  const front = apps.isError ? undefined : frontmostFrom(apps.data)

  return front === undefined ? frontmostFrom((await call(client, 'list_windows', {})).data) : front
}

async function cursor(client) {
  const answer = await call(client, 'get_cursor_position', {})

  return answer.isError ? null : cursorFrom(answer.data)
}

async function findWindow(client, launched, pid, timing) {
  let window = windowFrom(launched, pid)

  for (let tries = 0; window === null && tries < timing.windowTries; tries++) {
    await sleep(timing.pollMs)
    window = windowFrom((await call(client, 'list_windows', { pid })).data, pid)
  }
  return window
}

/** Windows opens the calculator in front: wait for the person to click another window. */
async function awaitOtherWindow(client, pid, timing) {
  const deadline = Date.now() + timing.clickWaitMs

  while (Date.now() < deadline) {
    const front = await frontmost(client, 'win32')

    if (front === undefined) return undefined
    if (front && front.pid !== pid) return front
    await sleep(timing.pollMs)
  }
  return null
}

async function readTree(client, pid, window) {
  const answer = await call(client, 'get_window_state', {
    pid,
    window_id: window,
    include_screenshot: false,
    include_accessibility_tree: true,
  })

  return answer.isError ? [] : treeStrings(answer)
}

async function press(client, pid, window) {
  const timings = []

  for (const { action, tool, arg } of ACTIONS) {
    const started = performance.now()
    const answer = await call(client, tool, {
      pid,
      window_id: window,
      ...arg,
      delivery_mode: 'background',
    })

    timings.push({ action, ms: Math.round(performance.now() - started), ok: !answer.isError })
  }
  return timings
}

async function launch(client, platform) {
  const target = CALCULATOR[platform]

  if (!target) throw new CannotRun(`plataforma sem calculadora conhecida: ${platform}`)
  const launched = await call(client, 'launch_app', target, 30_000)
  const pid = launched.data?.pid

  if (launched.isError || !Number.isInteger(pid)) throw new CannotRun('a calculadora não abriu')
  return { launched: launched.data, pid }
}

/** Runs every step and returns the checks and timings; `state.pid` is the calculator to close. */
export async function runSteps(client, { platform, noWait, timing }, state) {
  const permissions = await call(client, 'check_permissions', {})
  const denied = permissions.isError ? 'check_permissions' : deniedPermission(permissions.data)

  if (denied) throw new CannotRun(`permissão negada ou ilegível: ${denied}`)
  let pointerBefore = await cursor(client)
  let frontBefore = await frontmost(client, platform)
  const { launched, pid } = await launch(client, platform)

  state.pid = pid
  const window = await findWindow(client, launched, pid, timing)

  if (window === null) throw new CannotRun('a janela da calculadora não apareceu')
  let frontSkip = platform === 'linux' ? 'o GNOME não informa o app da frente' : undefined

  if (platform === 'win32') {
    const other = noWait ? null : await awaitOtherWindow(client, pid, timing)

    if (other === null) frontSkip = 'ninguém clicou em outra janela (ou --no-wait)'
    frontBefore = other
    pointerBefore = await cursor(client)
  }
  const before = await readTree(client, pid, window)
  const timings = await press(client, pid, window)
  const after = await readTree(client, pid, window)
  const pointerAfter = await cursor(client)
  const frontAfter = frontSkip ? undefined : await frontmost(client, platform)

  return {
    checks: [
      resultCheck(before, after, platform),
      pointerCheck(pointerBefore, pointerAfter),
      frontCheck(frontBefore, frontAfter, frontSkip),
    ],
    timings,
  }
}

export async function closeCalculator(client, pid) {
  if (pid === undefined) return
  try {
    await call(client, 'kill_app', { pid })
  } catch {
    // The calculator may already be gone with the driver.
  }
}
