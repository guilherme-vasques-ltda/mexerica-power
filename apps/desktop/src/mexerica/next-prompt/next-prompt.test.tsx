import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { handleComposerKeyDown } from '../../components/agent/panel/composerKeyDown'

import { updateNextPromptGeneration } from './client'
import { canInsertNextPrompt, selectNextPrompt, useNextPromptActions } from './offer'
import { setShowsNextPrompt, showsNextPrompt } from './preference'

import type { ComposerState } from '../../components/agent/panel/useComposerState'

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})
const { createRoot } = await import('react-dom/client')

test('owner and guest display preferences are independent on one device', () => {
  setShowsNextPrompt('owner', false)
  expect(showsNextPrompt('owner')).toBe(false)
  expect(showsNextPrompt('guest')).toBe(true)
  setShowsNextPrompt('owner', true)
  expect(showsNextPrompt('owner')).toBe(true)
})

test('an older server can offer text but does not receive a generation write', async () => {
  const write = mock(async (_sessionId: string, _teamId: string, _enabled: boolean) => ({
    version: 1 as const,
    generationEnabled: false,
  }))
  const scope = { sessionId: 'task', teamId: 'team' }
  const nextPrompt = {
    version: 1 as const,
    generationEnabled: true,
    canManageGeneration: true,
    shared: true,
    suggestionId: '3',
  }

  expect(selectNextPrompt('task', undefined, 'Legacy guess', true)?.text).toBe('Legacy guess')
  expect(await updateNextPromptGeneration(scope, false, write)).toBeNull()
  expect(
    await updateNextPromptGeneration(
      { ...scope, nextPrompt: { ...nextPrompt, canManageGeneration: false } },
      false,
      write,
    ),
  ).toBeNull()
  expect(write).not.toHaveBeenCalled()
  expect(await updateNextPromptGeneration({ ...scope, nextPrompt }, false, write)).toEqual({
    version: 1,
    generationEnabled: false,
  })
  expect(write.mock.calls).toEqual([['task', 'team', false]])
  await expect(updateNextPromptGeneration({ ...scope, nextPrompt }, true, write)).rejects.toThrow()
})

test('a stale button can neither accept nor dismiss after a switch or replacement; acceptance inserts only once', async () => {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const first = selectNextPrompt('first', '1', 'Review tests', true)!
  const next = { ...first, id: '2' }
  const other = { ...next, scope: 'second' }
  let choice: ReturnType<typeof useNextPromptActions>
  let draft = ''
  const insert = mock((text: string) => {
    draft = text
  })

  function Host({ offer }: { offer: typeof first }) {
    choice = useNextPromptActions(offer, () => canInsertNextPrompt(draft, 0, false, false))

    return null
  }

  try {
    await act(() => root.render(<Host offer={first} />))
    const old = choice!

    await act(() => root.render(<Host offer={next} />))
    expect(old(first, insert)).toBe(false)
    expect(old(first)).toBe(false)
    await act(() => root.render(<Host offer={other} />))
    expect(choice!(next, insert)).toBe(false)
    draft = ' '
    expect(choice!(other, insert)).toBe(false)
    draft = ''
    expect(choice!(other, insert)).toBe(true)
    expect(dom.document.querySelector('[role=status]')?.textContent).toBe('Suggestion inserted.')
    draft = ''
    expect(choice!(other, insert)).toBe(false)
    expect(insert.mock.calls).toEqual([['Review tests']])
  } finally {
    await act(() => root.unmount())
  }
})

test('only plain Tab, right arrow and Esc are consumed and never while composing', () => {
  const type = (key: string, flags = {}) => {
    const submit = mock(() => {})
    const next = mock((_insert: boolean) => true)
    const recallsOnKeyDown = mock(() => key === 'Escape')
    const evt = {
      key,
      nativeEvent: {},
      preventDefault: mock(() => {}),
      stopPropagation: mock(() => {}),
      ...flags,
    }
    const state = {
      nextPrompt: { scope: 'task', id: '1', text: 'Check' },
      canCompleteSuggestion: true,
      composingRef: { current: false },
      filePaths: [],
    } as unknown as ComposerState

    handleComposerKeyDown(evt as never, state, {
      readOnly: false,
      recallsOnKeyDown,
      insertText: () => {},
      submit,
      onNextPrompt: next,
    })
    expect(submit).not.toHaveBeenCalled()
    if (next.mock.calls.length) expect(recallsOnKeyDown).not.toHaveBeenCalled()

    return next.mock.calls
  }

  expect(type('Tab')).toEqual([[true]])
  expect(type('ArrowRight')).toEqual([[true]])
  expect(type('ArrowRight', { repeat: true })).toEqual([])
  expect(type('ArrowRight', { shiftKey: true })).toEqual([])
  expect(type('ArrowRight', { nativeEvent: { isComposing: true } })).toEqual([])
  expect(type('ArrowRight', { defaultPrevented: true })).toEqual([])
  expect(type('ArrowLeft')).toEqual([])
  expect(type(' ')).toEqual([])
  expect(type('Escape')).toEqual([[false]])
  expect(type('Tab', { shiftKey: true })).toEqual([])
  expect(type('Tab', { ctrlKey: true })).toEqual([])
  expect(type('Tab', { nativeEvent: { isComposing: true } })).toEqual([])
  expect(type('Escape', { nativeEvent: { keyCode: 229 } })).toEqual([])
  expect(canInsertNextPrompt('', 1, false, false)).toBe(false)
  expect(canInsertNextPrompt('', 0, true, false)).toBe(false)
  expect(selectNextPrompt('task', '3', 'x'.repeat(2001), true)).toBeNull()
})
