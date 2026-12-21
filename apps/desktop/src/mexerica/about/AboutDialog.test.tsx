import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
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
    error: (title: string) => toasts.push(`error:${title}`),
  },
}))

let version: () => Promise<string> = () => Promise.resolve('1.4.2')
const opened: string[] = []
let openFails = false

;(dom as unknown as { api: unknown }).api = {
  appGetVersion: () => version(),
  appOpenExternal: (url: string) =>
    openFails ? Promise.reject(new Error('blocked')) : Promise.resolve(void opened.push(url)),
}

const { AboutDialog } = await import('./AboutDialog')
const { createRoot } = await import('react-dom/client')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function show(onOpenUpdates = () => {}) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(createElement(AboutDialog, { open: true, onClose: () => {}, onOpenUpdates })),
  )
  await settle()
  const body = dom.document.body
  const button = (name: string) =>
    [...body.querySelectorAll('button')].find((node) => node.textContent?.includes(name)) as
      HTMLElement | undefined

  return { body, button, root }
}

beforeEach(() => {
  dom.document.body.innerHTML = ''
  toasts.length = 0
  opened.length = 0
  openFails = false
  version = () => Promise.resolve('1.4.2')
  Object.defineProperty(dom.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: () => Promise.resolve() },
  })
})

test('shows the installed version and copies only that number', async () => {
  const written: string[] = []

  Object.defineProperty(dom.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (value: string) => Promise.resolve(void written.push(value)) },
  })
  const { body, button, root } = await show()

  assert.ok(body.textContent?.includes('Sobre a Mexerica'))
  assert.ok(body.textContent?.includes('1.4.2'))
  await act(async () => button('Copiar versão')?.click())
  await settle()
  assert.deepEqual(written, ['1.4.2'])
  assert.deepEqual(toasts, ['ok:Versão copiada'])
  await act(() => root.unmount())
})

test('a denied clipboard says so and keeps the version on screen', async () => {
  Object.defineProperty(dom.navigator, 'clipboard', {
    configurable: true,
    value: { writeText: () => Promise.reject(new Error('denied')) },
  })
  const { body, button, root } = await show()

  await act(async () => button('Copiar versão')?.click())
  await settle()
  assert.deepEqual(toasts, ['error:Não deu para copiar. Selecione a versão e copie à mão.'])
  assert.ok(body.textContent?.includes('1.4.2'))
  await act(() => root.unmount())
})

test('an unreadable or malformed version offers no copy but keeps every link', async () => {
  version = () => Promise.resolve('não é versão')
  const { body, button, root } = await show()

  assert.ok(body.textContent?.includes('Versão indisponível'))
  assert.equal(button('Copiar versão'), undefined)
  assert.ok(button('Política de privacidade'))
  assert.ok(button('Beta para iPhone e iPad'))
  await act(() => root.unmount())
})

test('a failed version read shows the unavailable state, never an error text', async () => {
  version = () => Promise.reject(new Error('ipc down'))
  const { body, button, root } = await show()

  assert.ok(body.textContent?.includes('Versão indisponível'))
  assert.equal(body.textContent?.includes('ipc down'), false)
  assert.equal(button('Copiar versão'), undefined)
  assert.ok(button('Buscar atualizações'))
  await act(() => root.unmount())
})

test('closing before the version arrives ignores the late answer; reopening reads it again', async () => {
  let answer: ((value: string) => void) | undefined
  let reads = 0

  version = () => {
    reads++

    return new Promise((resolve) => {
      answer = resolve
    })
  }
  const first = await show()

  assert.ok(first.body.textContent?.includes('Carregando versão'))
  await act(() => first.root.unmount())
  await act(async () => answer?.('1.4.1'))
  version = () => {
    reads++

    return Promise.resolve('1.4.2')
  }
  const second = await show()

  assert.equal(reads, 2)
  assert.ok(second.body.textContent?.includes('1.4.2'))
  assert.equal(second.body.textContent?.includes('1.4.1'), false)
  await act(() => second.root.unmount())
})

test('links open the verified destination; a failed open is reported', async () => {
  const { body, button, root } = await show()

  await act(async () => button('Política de privacidade')?.click())
  await act(async () => button('Beta para iPhone e iPad')?.click())
  await settle()
  assert.deepEqual(opened, [
    'https://mexerica.app/privacidade/',
    'https://mexerica.app/pt/download/#iphone',
  ])
  assert.ok(body.textContent?.includes('Beta no TestFlight com vagas limitadas'))
  assert.equal(/App Store|Google Play/u.test(body.textContent ?? ''), false)
  openFails = true
  await act(async () => button('Documentação')?.click())
  await settle()
  assert.deepEqual(toasts, ['error:Não deu para abrir o link. Tente de novo.'])
  await act(() => root.unmount())
})

test('Check for updates hands off to the existing updater', async () => {
  let asked = 0
  const { button, root } = await show(() => asked++)

  await act(async () => button('Buscar atualizações')?.click())
  assert.equal(asked, 1)
  await act(() => root.unmount())
})
