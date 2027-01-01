// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://composer.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let customProvider = false
let card: string | undefined
const here = () => ({
  userId: 'u',
  deviceId: 'mac',
  agents: { codex: { cli: null }, 'claude-code': { cli: null }, opencode: { cli: null } },
  customProviders: customProvider ? { codex: { baseUrl: 'https://models.example.test/v1' } } : {},
})

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: here }))
mock.module('../../hooks/useAgentUpdates', () => ({ useAgentUpdates: () => new Map() }))
mock.module('../engine/useEngineOffer', () => ({
  useEngineOffer: () => ({
    data: card ? { build: 't', profiles: [{ runtimeId: 'local_u_mac_codex', card }] } : null,
  }),
}))
mock.module('../../components/agent/panel/useVoiceDictation', () => ({
  useVoiceDictation: () => ({ available: false, phase: { kind: 'idle' } }),
}))

const saving = Promise.withResolvers<string[]>()

Object.assign(window, {
  api: {
    attachmentDirectoryPaths: async () => [],
    readImageAttachment: async () => null,
    getPathForFile: () => '',
    savePastedAttachments: () => saving.promise,
    agentGetSessionConfig: async () => control('blind').data,
  },
})

const { createRoot } = await import('react-dom/client')
const { Composer } = await import('../../components/agent/panel/Composer')
const { claimComposerDrafts, saveComposerDraft } =
  await import('../../components/agent/panel/composerDrafts')
const { setAttachmentDragData } = await import('../../components/agent/panel/attachmentDrag')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { indexCatalog } = await import('../model-catalog/match')

const TITLE = 'The chosen model cannot read images directly.'
const KEPT = 'The photo stays here if you switch models.'

const model = (name: string, imageInput?: boolean) => ({
  id: `openai/${name}`,
  provider: 'openai',
  name,
  isNew: false,
  retired: false,
  successors: [],
  imageInput,
})
const catalog = () =>
  queryClient.setQueryData(
    queryKeys.modelCatalog('team'),
    indexCatalog([model('blind', false), model('sighted', true), model('silent')]),
  )

function control(current: string, over: Partial<ModelControl> = {}): ModelControl {
  return {
    teamId: 'team',
    runtimeId: 'local_u_mac_codex',
    open: false,
    setOpen: () => null,
    refresh: () => null,
    select: () => null,
    loading: false,
    saving: false,
    slow: false,
    data: {
      status: 'ready',
      options: [
        {
          kind: 'model',
          id: 'model',
          name: 'Model',
          currentValue: current,
          options: ['blind', 'sighted', 'silent', 'unlisted'].map((value) => ({
            value,
            name: value,
          })),
        },
      ],
    },
    ...over,
  }
}

const send = mock((_text: string, _paths: string[]) => true)
const drop = { current: null as ((data: DataTransfer) => void) | null }
const opened = mock((_open: boolean) => null)

type Props = Partial<Parameters<typeof Composer>[0]> & {
  current?: string
  picker?: Partial<ModelControl>
}

function Chat({ current = 'blind', picker, ...props }: Props) {
  const [open, setOpen] = useState(false)

  return (
    <Composer
      newChat
      onSend={send}
      onStop={() => null}
      dropRegisterRef={drop}
      newConversationModelControl={control(current, {
        open,
        setOpen: (next) => {
          opened(next)
          setOpen(next)
        },
        ...picker,
      })}
      {...props}
    />
  )
}

async function mount(ui: ReactNode) {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const render = (node: ReactNode) =>
    act(async () =>
      root.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>),
    )

  await render(ui)
  const close = async () => {
    await act(async () => root.unmount())
    host.remove()
    queryClient.clear()
    customProvider = false
    card = undefined
  }

  return { host, render, close }
}

async function attach(...paths: string[]) {
  const data = new DataTransfer()

  setAttachmentDragData(data, paths)
  await act(async () => drop.current?.(data))
}

const click = (host: HTMLElement, label: string) =>
  act(async () => {
    const found = [...host.querySelectorAll('button')].find(
      (node) => node.getAttribute('aria-label') === label || node.textContent === label,
    )

    assert.ok(found, label)
    found.click()
  })
const notice = (host: HTMLElement) =>
  [...host.querySelectorAll('[role=status]')].find((node) => node.textContent?.includes(TITLE))

test('warns only when the catalog says the model cannot read images', async () => {
  catalog()
  const view = await mount(<Chat />)

  await attach('/project/notes.txt')
  assert.equal(notice(view.host), undefined)
  await attach('/project/sample.png')
  assert.ok(notice(view.host)?.textContent?.includes(KEPT))
  for (const current of ['sighted', 'silent', 'unlisted']) {
    await view.render(<Chat current={current} />)
    assert.equal(notice(view.host), undefined, current)
  }
  await view.close()
})

test('no catalog, a custom provider or a compatible connection says nothing', async () => {
  const view = await mount(<Chat />)

  await attach('/project/sample.png')
  assert.equal(notice(view.host), undefined)
  await act(async () => {
    catalog()
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  assert.ok(notice(view.host))
  customProvider = true
  await view.render(<Chat />)
  assert.equal(notice(view.host), undefined)
  customProvider = false
  card = 'other'
  await view.render(<Chat />)
  assert.equal(notice(view.host), undefined)
  await view.close()
})

test('the model picked for the next message is the one that counts', async () => {
  catalog()
  const view = await mount(<Chat />)

  await attach('/project/sample.png')
  await view.render(<Chat picker={{ queued: [{ configId: 'model', value: 'sighted' }] }} />)
  assert.equal(notice(view.host), undefined)
  await view.close()
})

test('it stays until the last image is removed', async () => {
  catalog()
  const view = await mount(<Chat />)

  await attach('/project/one.png', '/project/two.JPG')
  await click(view.host, 'Remove image one.png')
  assert.ok(notice(view.host))
  await click(view.host, 'Remove image two.JPG')
  assert.equal(notice(view.host), undefined)
  await view.close()
})

test('See models only opens the picker; switching keeps the photo and the text', async () => {
  catalog()
  send.mockClear()
  opened.mockClear()
  const view = await mount(<Chat />)
  const editor = view.host.querySelector<HTMLElement>('[role=textbox]')

  assert.ok(editor)
  await act(async () => {
    editor.textContent = 'What is in this picture?'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
  })
  editor.focus()
  await attach('/project/sample.png')
  // The notice arrives without taking the focus from the message.
  assert.ok(document.activeElement === editor)
  const written = editor.textContent

  await click(view.host, 'See models')
  assert.deepEqual(opened.mock.calls, [[true]])
  await view.render(<Chat current="sighted" />)
  assert.equal(notice(view.host), undefined)
  assert.equal(editor.textContent, written)
  assert.ok(view.host.querySelector('[data-attachment-path="/project/sample.png"]'))
  assert.equal(send.mock.calls.length, 0)
  await view.render(<Chat />)
  await click(view.host, 'Send')
  assert.ok(send.mock.calls[0]?.[0].startsWith('What is in this picture?'))
  assert.deepEqual(send.mock.calls[0]?.[1], ['/project/sample.png'])
  await view.close()
})

test('a locked model warns without offering to switch', async () => {
  catalog()
  const view = await mount(<Chat modelLocked="This topic keeps its model." />)

  await attach('/project/sample.png')
  assert.ok(notice(view.host))
  assert.ok(!view.host.textContent?.includes(KEPT))
  assert.ok(!view.host.textContent?.includes('See models'))
  await view.close()
})

test('offline, the warning changes nothing about keeping the message', async () => {
  catalog()
  send.mockClear()
  const view = await mount(<Chat outbox={{ isOffline: true, keeps: 'all' }} />)

  await attach('/project/sample.png')
  assert.ok(notice(view.host))
  await click(view.host, 'Send')
  assert.deepEqual(send.mock.calls[0]?.[1], ['/project/sample.png'])
  await view.close()
})

test('a reopened draft with an image warns again', async () => {
  catalog()
  claimComposerDrafts('u')
  saveComposerDraft('draft:image', {
    text: 'Look',
    filePaths: ['/project/sample.png'],
    folderPaths: [],
  })
  const view = await mount(<Chat draftKey="draft:image" />)

  assert.ok(notice(view.host))
  await view.close()
})

test('a pasted image still being saved counts; a pasted file does not', async () => {
  catalog()
  const view = await mount(<Chat />)
  const editor = view.host.querySelector<HTMLElement>('[role=textbox]')

  assert.ok(editor)
  const paste = (name: string, type: string) =>
    act(async () => {
      const event = new Event('paste', { bubbles: true, cancelable: true })

      Object.defineProperty(event, 'clipboardData', {
        value: { files: [new File(['x'], name, { type })], items: [], types: ['Files'] },
      })
      editor.dispatchEvent(event)
    })

  await paste('notes.pdf', 'application/pdf')
  assert.equal(notice(view.host), undefined)
  await paste('image.png', 'image/png')
  assert.ok(notice(view.host))
  await act(async () => saving.resolve([]))
  await view.close()
})

test('an open conversation warns from its own model', async () => {
  catalog()
  const view = await mount(
    <Composer
      modelSession={{ sessionId: 'chat', teamId: 'team', runtimeId: 'local_u_mac_codex' }}
      onSend={send}
      onStop={() => null}
      dropRegisterRef={drop}
    />,
  )

  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  await attach('/project/sample.png')
  assert.ok(notice(view.host))
  await view.close()
})
