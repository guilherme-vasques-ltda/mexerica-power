// A stand-in Cua Driver for the bench's tests: a small executable Node script that speaks the
// same newline-delimited MCP and keeps a fake calculator. `scenario` bends one answer at a time.
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

function fakeDriver(scenario, log) {
  const { appendFileSync } = require('node:fs')
  const calc = { pid: 4242, window: 7, shown: '0', running: false }
  let cursorReads = 0
  let entry = ''
  const tools = [
    'check_permissions',
    'get_cursor_position',
    'list_apps',
    'launch_app',
    'list_windows',
    'get_window_state',
    'type_text',
    'press_key',
    'kill_app',
  ].filter((name) => name !== scenario.missingTool)
  const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
  const handlers = {
    check_permissions: () =>
      text({ accessibility: !scenario.permissionDenied, screen_recording: true }),
    get_cursor_position: () => {
      cursorReads++
      return {
        content: [],
        structuredContent: { x: 10 + (scenario.pointerMoves && cursorReads > 1 ? 3 : 0), y: 20 },
      }
    },
    list_apps: () =>
      text({
        apps: [
          { pid: 100, name: 'Editor', ...(scenario.noFrontField ? {} : { active: true }) },
          ...(calc.running
            ? [
                {
                  pid: calc.pid,
                  name: 'Calculator',
                  ...(scenario.noFrontField ? {} : { active: false }),
                },
              ]
            : []),
        ],
      }),
    launch_app: () => {
      calc.running = true
      return {
        content: [{ type: 'text', text: 'launched' }],
        structuredContent: { pid: calc.pid, windows: [] },
      }
    },
    list_windows: () =>
      text({
        windows: calc.running
          ? [{ window_id: calc.window, pid: calc.pid, is_on_screen: true }]
          : [],
      }),
    get_window_state: () => {
      if (scenario.unreadableTree) return { content: [{ type: 'text', text: '' }] }
      return {
        content: [
          {
            type: 'text',
            text: '- [84] AXWindow "Calculator"\n  - [3] AXStaticText "' + calc.shown + '"',
          },
        ],
      }
    },
    type_text: (args) => {
      entry += args.text
      calc.shown = args.text === '*' ? calc.shown : entry.split('*').at(-1)
      return text({ ok: true })
    },
    press_key: () => {
      const [a, b] = entry.split('*').map(Number)
      calc.shown = scenario.wrongResult ? '0' : String(a * b)
      return text({ ok: true })
    },
    kill_app: () => {
      calc.running = false
      return text({ ok: true })
    },
  }
  const send = (message) =>
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  require('node:readline')
    .createInterface({ input: process.stdin })
    .on('line', (line) => {
      const message = JSON.parse(line)

      if (message.method === 'tools/call')
        appendFileSync(log, JSON.stringify(message.params) + '\n')
      if (message.id === undefined) return
      if (message.params?.name && message.params.name === scenario.crashOn) process.exit(3)
      if (message.method === 'initialize')
        send({ id: message.id, result: { protocolVersion: '2025-06-18', capabilities: {} } })
      else if (message.method === 'tools/list')
        send({ id: message.id, result: { tools: tools.map((name) => ({ name })) } })
      else if (message.method === 'tools/call')
        send({ id: message.id, result: handlers[message.params.name](message.params.arguments) })
      else send({ id: message.id, error: { code: -32601, message: 'no such method' } })
    })
}

/** Writes an executable fake driver; `calls()` returns the tool calls it received. */
export function writeFakeDriver(scenario = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'engine-bench-'))
  const file = path.join(dir, 'cua-driver')
  const log = path.join(dir, 'calls.log')

  writeFileSync(log, '')
  writeFileSync(
    file,
    [
      '#!/usr/bin/env node',
      "if (process.argv[2] === '--version') { console.log('cua-driver 0.76.7-fake'); process.exit(0) }",
      `(${fakeDriver.toString()})(${JSON.stringify(scenario)}, ${JSON.stringify(log)})`,
    ].join('\n'),
  )
  chmodSync(file, 0o755)
  return {
    dir,
    file,
    calls: () =>
      readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  }
}
