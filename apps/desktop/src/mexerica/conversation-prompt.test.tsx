import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { useComposerSeed } from '../components/agent/panel/useComposerSeed'
import { useLocalPromptSeed } from '../components/agent/visualize/visualizePromptContext'

import type { AgentPromptSeed } from '../components/agent/panel/model'
import type { ComposerState } from '../components/agent/panel/useComposerState'

const dom = new Window()
const frames = new Map<number, FrameRequestCallback>()
let frameId = 0

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback)

    return frameId
  },
  cancelAnimationFrame: (id: number) => frames.delete(id),
})

const { createRoot } = await import('react-dom/client')

test('a suggested prompt cannot cross conversation boundaries before it is sent', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const sent: [string, string][] = []
  let workspaceConsumed = 0
  const pending: AgentPromptSeed = { nonce: 1, autoSend: true, text: 'Workspace fixture' }
  let suggest: ((text: string) => void) | undefined
  const state = { seedAlreadySeen: () => false } as unknown as ComposerState

  function Composer({
    scope,
    busy,
    workspace,
  }: {
    scope: string
    busy: boolean
    workspace?: boolean
  }) {
    const prompt = useLocalPromptSeed(
      workspace ? pending : null,
      () => workspaceConsumed++,
      true,
      scope,
    )

    suggest = prompt.actions?.send
    useComposerSeed(state, {
      readOnly: false,
      sendBlocked: false,
      streaming: busy,
      pendingSeed: prompt.seed,
      onSeedConsumed: prompt.consumed,
      clearDraft: () => {},
      insertText: () => {},
      insertMention: () => {},
      onSend: (text) => {
        sent.push([scope, text])

        return true
      },
    })

    return null
  }

  async function flushFrames() {
    await act(() => {
      for (const [id, frame] of frames) {
        frames.delete(id)
        frame(0)
      }
    })
  }

  try {
    await act(() => root.render(<Composer scope="first" busy />))
    const firstSuggestion = suggest!

    await act(() => firstSuggestion('Unsent first fixture'))
    await act(() => root.render(<Composer scope="second" busy={false} workspace />))
    await act(() => firstSuggestion('Outdated first fixture'))
    await flushFrames()
    expect(sent).toEqual([['second', 'Workspace fixture']])
    expect(workspaceConsumed).toBe(1)

    await act(() => root.render(<Composer scope="second" busy={false} />))
    await act(() => suggest?.('Scheduled second fixture'))
    await act(() => root.render(<Composer scope="third" busy={false} />))
    await flushFrames()
    expect(sent).toEqual([['second', 'Workspace fixture']])
  } finally {
    await act(() => root.unmount())
  }
})

test('a first-task starter is discarded on a scope or availability change before insertion', async () => {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)
  const insert = dom.document.createElement('div') as unknown as HTMLDivElement
  const inserted: string[] = []
  const sent: string[] = []
  let prepare: ((text: string) => void) | undefined
  const state = {
    ref: { current: insert },
    readText: () => '',
    readFilePaths: () => [],
    composingRef: { current: false },
    seedAlreadySeen: () => false,
  } as unknown as ComposerState

  function Composer({ scope, allowed }: { scope: string; allowed: boolean }) {
    const prompt = useLocalPromptSeed(null, undefined, true, scope, allowed)

    prepare = prompt.insertIntoEmpty
    useComposerSeed(state, {
      readOnly: false,
      sendBlocked: false,
      streaming: false,
      pendingSeed: prompt.seed,
      onSeedConsumed: prompt.consumed,
      clearDraft: () => {},
      insertText: (text) => inserted.push(text),
      insertMention: () => {},
      onSend: (text) => {
        sent.push(text)

        return true
      },
    })

    return null
  }

  const render = (scope: string, allowed = true) =>
    act(() => root.render(<Composer {...{ scope, allowed }} />))
  const flushFrames = () =>
    act(() => {
      for (const [id, frame] of frames) {
        frames.delete(id)
        frame(0)
      }
    })

  try {
    const original = JSON.stringify(['user', 'team', 'tab', 'session'])

    for (const next of [
      ['user', 'team', 'another-tab', 'another-session'],
      ['user', 'another-team', 'tab', 'session'],
      ['another-user', 'team', 'tab', 'session'],
    ]) {
      await render(original)
      const oldPrepare = prepare

      await act(() => oldPrepare?.('Starter in the original chat'))
      await render(JSON.stringify(next))
      await act(() => oldPrepare?.('Stale click'))
      await flushFrames()
      assertNoInsertion()
    }
    await render(original)
    await act(() => prepare?.('A pending send arrives'))
    await render(original, false)
    await flushFrames()
    await render(original)
    await flushFrames()
    assertNoInsertion()

    await act(() => prepare?.('The current empty draft'))
    await flushFrames()
    expect(inserted).toEqual(['The current empty draft'])
    expect(sent).toEqual([])
  } finally {
    await act(() => root.unmount())
  }

  function assertNoInsertion() {
    expect(inserted).toEqual([])
    expect(sent).toEqual([])
  }
})
