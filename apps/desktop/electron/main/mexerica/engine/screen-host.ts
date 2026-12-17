import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { unavailable } from './bindings.ts'
import { fields } from './chat-tools.ts'
import { exclusiveScreen, pauseScreen } from './screen-interlock.ts'
import { screenOperation } from './screen-tools.ts'

import type { ScreenInput, ScreenOperation } from './screen-tools.ts'
import type { CuaCall, CuaToolResult } from '../../local-runtime/cua-host.ts'

export type ScreenWindow = { pid: number; windowId: number; bundle: string; generation: string }
export type ScreenDeps = {
  current: () => ScreenWindow | null
  access: (kind: 'screen' | 'apps') => boolean
  ready: (signal: AbortSignal) => Promise<void>
  approve: (
    window: ScreenWindow,
    operation: ScreenOperation,
    hash: string,
    signal: AbortSignal,
  ) => Promise<() => void>
  driver: (
    validate: () => void,
    signal: AbortSignal,
  ) => { run: (call: CuaCall) => Promise<CuaToolResult>; close: () => void }
}
const bundle = 'com.apple.TextEdit'
let busy = false

function checkedWindow(value: ScreenWindow | null) {
  if (
    value?.bundle !== bundle ||
    !Number.isSafeInteger(value.pid) ||
    value.pid <= 1 ||
    value.pid === process.pid ||
    !Number.isSafeInteger(value.windowId) ||
    value.windowId <= 0 ||
    !/^([a-f0-9]{8}-)([a-f0-9]{4}-){3}[a-f0-9]{12}$/iu.test(value.generation)
  )
    throw unavailable()

  return { ...value }
}

function editor(reply: CuaToolResult, target: ScreenWindow) {
  const data = fields(reply.structuredContent)
  const { snapshot_id: snapshot, elements } = data

  if (
    reply.isError ||
    data.pid !== target.pid ||
    data.window_id !== target.windowId ||
    data.truncated !== false ||
    data.truncation_reason ||
    data.elements_complete !== false ||
    data.degraded_reason ||
    !Array.isArray(elements) ||
    data.returned_element_count !== elements.length ||
    elements.length > 128 ||
    typeof snapshot !== 'string' ||
    !/^s[0-9a-f]{8}$/u.test(snapshot)
  )
    throw unavailable()
  const rows = elements.map(fields)

  if (
    rows.some(
      (row) =>
        typeof row.role !== 'string' || /secure|password|sheet|dialog|textfield/iu.test(row.role),
    )
  )
    throw unavailable()
  const areas = rows.filter((x) => x.role === 'AXTextArea')
  const field = areas[0]

  if (
    areas.length !== 1 ||
    typeof field.element_index !== 'number' ||
    !Number.isSafeInteger(field.element_index) ||
    field.element_index < 0 ||
    field.element_token !== `${snapshot}:${String(field.element_index)}` ||
    typeof field.value !== 'string' ||
    Buffer.byteLength(field.value) > 4096
  )
    throw unavailable()

  return { token: field.element_token, text: field.value }
}

export async function runScreen(input: ScreenInput, deps: ScreenDeps) {
  const { turn, owner, hash, signal, recheck } = input
  const operation = screenOperation(input.operation)

  if (busy || !owner || !turn || !/^[a-f0-9]{64}$/u.test(hash)) throw unavailable()
  const permitted = () => {
    signal.throwIfAborted()
    if (!deps.access('screen') || (operation.action !== 'view' && !deps.access('apps')))
      throw unavailable()
  }

  permitted()
  busy = true
  try {
    await deps.ready(signal)
    permitted()
    const target = checkedWindow(deps.current())
    const effect = createHash('sha256')
      .update(JSON.stringify(['screen-v1', owner, turn, hash, target, operation]))
      .digest('hex')
    const resume = pauseScreen()
    let consume: () => void

    try {
      consume = await deps.approve(target, operation, effect, signal)
    } finally {
      resume()
    }
    await deps.ready(signal)
    await recheck()

    return await exclusiveScreen(signal, async (stop) => {
      const validate = () => {
        stop.throwIfAborted()
        permitted()
        if (!isDeepStrictEqual(checkedWindow(deps.current()), target)) throw unavailable()
      }

      validate()
      consume()
      const driver = deps.driver(validate, stop)

      try {
        const session = randomUUID()
        const call = async (tool: string, args: Record<string, unknown>) => {
          await recheck()
          validate()
          const reply = await driver.run({ tool, arguments: args, session, turn })

          validate()
          if (reply.isError) throw unavailable()

          return reply
        }
        const state = await call('get_window_state', {
          pid: target.pid,
          window_id: target.windowId,
          tree_format: 'elements',
          include_screenshot: false,
          max_elements: 128,
        })
        const field = editor(state, target)

        if (operation.action === 'view') return field.text
        const args = { element_token: field.token, delivery_mode: 'background' }

        if (operation.action === 'click') await call('click', args)
        else if (operation.action === 'type')
          await call('type_text', { ...args, text: operation.text, literal: true })
        else await call('scroll', { ...args, direction: operation.action, amount: 1 })

        return 'submitted'
      } finally {
        driver.close()
      }
    })
  } finally {
    busy = false
  }
}
