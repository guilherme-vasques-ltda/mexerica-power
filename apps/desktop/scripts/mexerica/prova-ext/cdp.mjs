// Proof branch only: Chrome started on a DevTools pipe, the only way a branded Chrome loads an unpacked extension.
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function chrome() {
  const child = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'chrome-')),
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,900',
      '--window-position=0,25',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  )
  const [, , , input, output] = child.stdio
  let next = 0
  let buffer = ''
  const waiting = new Map()
  output.on('data', (chunk) => {
    buffer += chunk
    let end
    while ((end = buffer.indexOf('\0')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end))
      buffer = buffer.slice(end + 1)
      waiting.get(message.id)?.(message)
      waiting.delete(message.id)
    }
  })
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++next
      const timer = setTimeout(() => reject(new Error(method + ': no answer')), 30000)
      waiting.set(id, (m) => {
        clearTimeout(timer)
        if (m.error) reject(new Error(method + ': ' + m.error.message))
        else resolve(m.result)
      })
      input.write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    })

  return { send, child }
}
