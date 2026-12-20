// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { ARTIFACT_FRAME_NAME } from './artifactFrameName'
import { ARTIFACT_POLICY } from './artifactSandbox'

async function mount(props: Record<string, unknown>) {
  // The frame's document is not loaded here: only what the app does with it is under test.
  const dom = new Window({
    settings: { disableJavaScriptEvaluation: true, disableIframePageLoading: true },
  })
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }

  const { createRoot } = await import('react-dom/client')
  const { ArtifactFrame } = await import('./ArtifactFrame')
  const host = dom.document.createElement('div')

  dom.document.body.appendChild(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(() =>
    root.render(createElement(ArtifactFrame, { html: '<p>hi</p>', title: 'T', ...props })),
  )
  const frame = () => host.querySelector('iframe')

  return { dom, host, root, frame }
}

test('the frame is named for the navigation guard and carries the policy first', async () => {
  const { frame, root } = await mount({})
  const srcdoc = frame()?.getAttribute('srcdoc') ?? ''

  assert.equal(frame()?.getAttribute('name'), ARTIFACT_FRAME_NAME)
  assert.ok(srcdoc.indexOf(ARTIFACT_POLICY) > 0)
  assert.ok(srcdoc.indexOf(ARTIFACT_POLICY) < srcdoc.indexOf('<p>hi</p>'))
  await act(() => root.unmount())
})

test('a load the policy blocked is reported in words the person can act on', async () => {
  const errors: string[] = []
  const blocked: string[] = []
  const { dom, frame, root } = await mount({
    onError: (message: string) => errors.push(message),
    onBlocked: (url: string) => blocked.push(url),
  })
  const page = {}
  const srcdoc = frame()?.getAttribute('srcdoc') ?? ''
  const channel = /var channel="([^"]+)"/.exec(srcdoc)?.[1]

  Object.defineProperty(frame(), 'contentWindow', { configurable: true, value: page })
  const post = async (data: unknown, source: unknown, origin = 'null') => {
    await act(() => {
      const event = new dom.MessageEvent('message', { data, origin })

      Object.defineProperty(event, 'source', { value: source })
      dom.dispatchEvent(event)
    })
  }

  await post({ nuphosArtifact: channel, type: 'blocked', message: 'https://cdn.example/x.js' }, {})
  assert.deepEqual(blocked, [], 'only the frame itself is heard')
  await post(
    { nuphosArtifact: channel, type: 'blocked', message: 'https://cdn.example/x.js' },
    page,
    'https://example.com',
  )
  assert.deepEqual(blocked, [], 'only an opaque frame origin is accepted')
  await post(
    { nuphosArtifact: channel, type: 'blocked', message: 'https://cdn.example/x.js' },
    page,
  )
  assert.deepEqual(blocked, ['https://cdn.example/x.js'])
  assert.equal(errors.length, 1)
  assert.match(errors[0], /https:\/\/cdn\.example\/x\.js/)
  assert.match(errors[0], /does not load anything from the web/)
  await act(() => root.unmount())
})

test('a link the page hands over opens only while the person is clicking in the frame', async () => {
  const { dom, frame, root } = await mount({})
  const page = {}
  const opened: string[] = []
  const channel = /var channel="([^"]+)"/.exec(frame()?.getAttribute('srcdoc') ?? '')?.[1]
  const activation = { isActive: false }

  Object.defineProperty(frame(), 'contentWindow', { configurable: true, value: page })
  Object.defineProperty(dom.navigator, 'userActivation', { configurable: true, value: activation })
  dom.open = ((url: string) => {
    opened.push(url)

    return null
  }) as typeof dom.open
  const post = async (message: string) => {
    await act(() => {
      const event = new dom.MessageEvent('message', {
        data: { nuphosArtifact: channel, type: 'open', message },
        origin: 'null',
      })

      Object.defineProperty(event, 'source', { value: page })
      dom.dispatchEvent(event)
    })
  }

  await post('https://example.com/a')
  assert.deepEqual(opened, [], 'no click, no window')
  activation.isActive = true
  Object.defineProperty(dom.document, 'activeElement', { configurable: true, get: frame })
  await post('file:///etc/hosts')
  assert.deepEqual(opened, [], 'only web and mail links')
  await post('https://example.com/a')
  await post('https://example.com/b')
  assert.deepEqual(opened, ['https://example.com/a'], 'one link per click')
  await act(() => root.unmount())
})

test('a simulation reports local clicks but never opens a browser tab', async () => {
  const targets: unknown[] = []
  const { dom, frame, root } = await mount({
    simulation: true,
    html: '<button data-goto="done">Confirm</button>',
    onClickTarget: (target: unknown) => targets.push(target),
  })
  const page = {}
  const channel = /var channel="([^"]+)"/.exec(frame()?.getAttribute('srcdoc') ?? '')?.[1]
  const opened: string[] = []

  Object.defineProperty(frame(), 'contentWindow', { configurable: true, value: page })
  Object.defineProperty(dom.navigator, 'userActivation', {
    configurable: true,
    value: { isActive: true },
  })
  Object.defineProperty(dom.document, 'activeElement', { configurable: true, get: frame })
  dom.open = ((url: string) => {
    opened.push(url)

    return null
  }) as typeof dom.open
  const localClick = { goto: 'done', text: 'Confirm', clickable: true, declared: true }

  for (const [type, message] of [
    ['open', 'https://example.com/'],
    ['click', JSON.stringify(localClick)],
  ]) {
    const event = new dom.MessageEvent('message', {
      data: { nuphosArtifact: channel, type, message },
      origin: 'null',
    })

    Object.defineProperty(event, 'source', { value: page })
    dom.dispatchEvent(event)
  }
  assert.deepEqual(targets, [localClick])
  assert.deepEqual(opened, [])
  await act(() => root.unmount())
})
