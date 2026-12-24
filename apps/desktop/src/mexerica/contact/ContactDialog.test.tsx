import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

// A Windows computer, where a long email link does not open.
const dom = new Window({
  settings: { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } },
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'pt-BR')

const toasts: string[] = []

void mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (title: string) => toasts.push(`ok:${title}`),
    error: (...args: string[]) => toasts.push(`error:${args.join('|')}`),
  },
}))

const calls: { name: string; args: unknown[] }[] = []
const requests: string[] = []
let openFails = false

function connectTo(webBaseUrl: string) {
  ;(dom as unknown as { api: unknown }).api = new Proxy(
    { webBaseUrl },
    {
      get: (target, name: string) =>
        name in target
          ? target.webBaseUrl
          : (...args: unknown[]) => {
              calls.push({ name, args })

              return openFails ? Promise.reject(new Error(String(args[0]))) : Promise.resolve()
            },
    },
  )
}

Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  value: (url: string) => {
    requests.push(String(url))

    return Promise.reject(new Error('no network in this test'))
  },
})
connectTo('https://web.mexerica.app')

const { contactLink, contactLinkFits } = await import('./contact')
const { ContactDialog } = await import('./ContactDialog')
const { createRoot } = await import('react-dom/client')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function show() {
  let closed = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  const onClose = () => {
    closed += 1
  }

  await act(() => root.render(createElement(ContactDialog, { onClose })))
  await settle()
  const body = dom.document.body
  const button = (name: string) => {
    const found = [...body.querySelectorAll('button')].find((node) => node.textContent === name)

    assert.ok(found, name)

    return found as unknown as HTMLButtonElement
  }
  const write = async (text: string) => {
    const field = body.querySelector('textarea') as unknown as HTMLTextAreaElement

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(
        field,
        text,
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  }
  const click = async (name: string) => {
    await act(async () => button(name).click())
    await settle()
  }

  return { body, button, write, click, closed: () => closed, root }
}

beforeEach(() => {
  dom.document.body.innerHTML = ''
  toasts.length = 0
  calls.length = 0
  requests.length = 0
  openFails = false
})

for (const [route, address] of [
  ['the official server', 'https://web.mexerica.app'],
  ['a self-hosted server', 'https://mexerica.empresa.example'],
] as const)
  test(`on ${route}, only the button opens a draft with just what the person wrote`, async () => {
    connectTo(address)
    const { body, button, write, click, root } = await show()

    assert.ok(body.textContent?.includes('Para: support@mexerica.app'))
    assert.ok(body.textContent?.includes('ficam com quem cuida dele'))
    assert.equal(button('Abrir no e-mail').disabled, true)
    await write('Olá, equipe!\nO botão & o menu somem 100%?')
    assert.deepEqual(calls, [])

    await click('Abrir no e-mail')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].name, 'appOpenExternal')
    const link = new URL(String(calls[0].args[0]))

    assert.equal(link.protocol + link.pathname, 'mailto:support@mexerica.app')
    assert.deepEqual(Object.fromEntries(link.searchParams), {
      subject: 'Mensagem para a equipe do Mexerica',
      body: 'Olá, equipe!\r\nO botão & o menu somem 100%?',
    })
    assert.ok(body.textContent?.includes('Termine no seu app de e-mail.'))
    assert.deepEqual(requests, [])
    await act(() => root.unmount())
  })

test('cancelling closes without opening anything', async () => {
  const { write, click, closed, root } = await show()

  await write('Mudei de ideia')
  await click('Cancelar')
  assert.equal(closed(), 1)
  assert.deepEqual(calls, [])
  assert.deepEqual(requests, [])
  await act(() => root.unmount())
})

test('a failure names the address and never repeats the message', async () => {
  openFails = true
  const { body, write, click, root } = await show()

  await write('texto reservado')
  await click('Abrir no e-mail')
  assert.deepEqual(toasts, [
    'error:Não deu para abrir seu app de e-mail. Copie a mensagem e envie para support@mexerica.app.',
  ])
  assert.equal(body.textContent?.includes('Termine no seu app'), false)
  await act(() => root.unmount())
})

test('only Windows limits the length, so a short text in Japanese still opens elsewhere', () => {
  const link = contactLink('Mexerica', 'あ'.repeat(400))

  assert.equal(contactLinkFits(link, true), false)
  assert.equal(contactLinkFits(link, false), true)
})

test('a denied clipboard says how to copy by hand', async () => {
  Object.defineProperty(dom.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: () => Promise.reject(new Error('denied')) },
  })
  const { write, click, root } = await show()

  await write('Olá')
  await click('Copiar mensagem')
  assert.deepEqual(toasts, [
    'error:Não foi possível copiar a mensagem|Selecione e copie o texto manualmente.',
  ])
  await act(() => root.unmount())
})

test('on Windows, a text too long for an email link is copied instead', async () => {
  const written: string[] = []

  Object.defineProperty(dom.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (value: string) => Promise.resolve(void written.push(value)) },
  })
  const { body, button, write, click, root } = await show()
  const long = 'a'.repeat(2500)

  await write(long)
  assert.equal(button('Abrir no e-mail').disabled, true)
  assert.ok(body.textContent?.includes('longo demais'))
  await click('Copiar mensagem')
  assert.deepEqual(written, [long])
  assert.deepEqual(toasts, ['ok:Copiado'])
  assert.deepEqual(calls, [])
  await act(() => root.unmount())
})
