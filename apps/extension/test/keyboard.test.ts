import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { forgetCdpTab, lookTab, performTabAction } from '../src/background/cdp-driver'
import { keyEvents } from '../src/background/keyboard'

import type { BrowserAction } from '../src/shared/protocol'

describe('keyEvents', () => {
  test('Enter and Space carry the key code and the text they insert', () => {
    expect(keyEvents('Enter')).toEqual([
      {
        type: 'keyDown',
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        text: '\r',
        unmodifiedText: '\r',
      },
      { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
    ])
    expect(keyEvents('Space')).toEqual(keyEvents(' '))
    expect(keyEvents('Space')[0]).toMatchObject({ key: ' ', text: ' ' })
  })

  test('Backspace carries the key code and no text', () => {
    expect(keyEvents('Backspace')).toEqual([
      { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
      { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
    ])
  })

  test('an unmapped key never gains text', () => {
    expect(keyEvents('a')).toEqual([
      { type: 'keyDown', key: 'a' },
      { type: 'keyUp', key: 'a' },
    ])
  })
})

const chromePath = ['chromium', 'google-chrome', 'google-chrome-stable']
  .map((name) => Bun.which(name))
  .find(Boolean)

const PAGE = `<!doctype html><title>form</title>
<form action="/sent"><input id="name" name="name" placeholder="Name" value="old"><button>Send</button></form>
<textarea placeholder="Text">abc</textarea>
<div role="textbox" contenteditable="true" aria-label="Chat"></div>
<script>document.querySelector('[role=textbox]').addEventListener('keydown', (e) => {
  if (e.keyCode === 13) { e.preventDefault(); document.title = 'chat:' + e.target.textContent }
})</script>`

describe.skipIf(!chromePath)('keys in a real Chrome page', () => {
  const tabId = 1
  const profile = mkdtempSync(join(tmpdir(), 'mexerica-keys-'))
  const pending = new Map<number, (message: { result?: unknown; error?: unknown }) => void>()
  const previousChrome = (globalThis as { chrome?: unknown }).chrome
  let server: ReturnType<typeof Bun.serve>
  let browser: ReturnType<typeof Bun.spawn>
  let socket: WebSocket
  let nextId = 0

  const send = <T>(method: string, params: Record<string, unknown> = {}): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = ++nextId

      pending.set(id, ({ result, error }) =>
        error ? reject(new Error(JSON.stringify(error))) : resolve(result as T),
      )
      socket.send(JSON.stringify({ id, method, params }))
    })

  const read = async <T>(expression: string): Promise<T> => {
    const { result } = await send<{ result: { value: T } }>('Runtime.evaluate', {
      expression,
      returnByValue: true,
    })

    return result.value
  }

  const until = async (expression: string): Promise<void> => {
    for (let i = 0; i < 60; i++) {
      if (await read<boolean>(expression).catch(() => false)) return
      await Bun.sleep(50)
    }
    throw new Error(`Timed out: ${expression}`)
  }

  const act = (action: BrowserAction) =>
    performTabAction({ tabId, action, newLock: async () => null })
  const refOf = async (label: string) => {
    const { elements } = await lookTab(tabId)
    const found = elements.find((element) => element.text.startsWith(label))

    if (!found) throw new Error(`No element labelled ${label}`)

    return { ref: found.ref }
  }

  beforeAll(async () => {
    server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (request) =>
        new Response(new URL(request.url).pathname === '/sent' ? '<title>sent</title>' : PAGE, {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    })
    browser = Bun.spawn(
      [
        chromePath as string,
        '--headless=new',
        '--no-sandbox',
        '--no-first-run',
        '--remote-debugging-port=0',
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      { stdout: 'ignore', stderr: 'ignore' },
    )
    const portFile = join(profile, 'DevToolsActivePort')
    let port = ''

    for (let i = 0; i < 300 && !port; i++) {
      await Bun.sleep(50)
      port = await Bun.file(portFile)
        .text()
        .then((text) => text.split('\n')[0] ?? '')
        .catch(() => '')
    }
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as {
      type: string
      webSocketDebuggerUrl: string
    }[]
    const page = targets.find((target) => target.type === 'page')

    socket = new WebSocket(page!.webSocketDebuggerUrl)
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data))

      const settle = pending.get(Number(message.id))

      pending.delete(Number(message.id))
      if (typeof settle === 'function') settle(message)
    }
    await new Promise((resolve) => (socket.onopen = resolve))
    ;(globalThis as { chrome?: unknown }).chrome = {
      debugger: {
        attach: async () => {},
        sendCommand: (_target: unknown, method: string, params?: Record<string, unknown>) =>
          send(method, params),
      },
    }
  }, 30_000)

  beforeEach(async () => {
    forgetCdpTab(tabId)
    await send('Page.navigate', { url: `http://127.0.0.1:${server.port}/?${nextId}` })
    await until(`document.title === 'form' && document.readyState === 'complete'`)
  })

  afterAll(async () => {
    ;(globalThis as { chrome?: unknown }).chrome = previousChrome
    socket?.close()
    browser?.kill()
    await browser?.exited
    server?.stop(true)
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  })

  test('Enter in a form field submits the form', async () => {
    await act({ kind: 'click', target: await refOf('Name') })
    await act({ kind: 'press', key: 'Enter' })
    await until(`location.pathname === '/sent'`)
  })

  test('Enter in a textarea breaks the line', async () => {
    await act({ kind: 'click', target: await refOf('Text') })
    await act({ kind: 'press', key: 'Enter' })
    expect(await read(`document.querySelector('textarea').value`)).toBe('abc\n')
  })

  test('Backspace deletes a character', async () => {
    await act({ kind: 'click', target: await refOf('Text') })
    await act({ kind: 'press', key: 'Backspace' })
    expect(await read(`document.querySelector('textarea').value`)).toBe('ab')
  })

  test('filling with empty text clears the field', async () => {
    await act({ kind: 'fill', target: await refOf('Name'), text: '' })
    expect(await read(`document.querySelector('#name').value`)).toBe('')
  })

  test('Enter in a chat box arrives with its key code', async () => {
    await act({ kind: 'type', target: await refOf('Chat'), text: 'olá' })
    await act({ kind: 'press' })
    expect(await read('document.title')).toBe('chat:olá')
  })

  test('filling a rich text box replaces its content', async () => {
    const target = await refOf('Chat')

    await act({ kind: 'fill', target, text: 'first draft' })
    await act({ kind: 'fill', target, text: 'ção 😀' })
    expect(await read(`document.querySelector('[role=textbox]').textContent`)).toBe('ção 😀')
  })
})
