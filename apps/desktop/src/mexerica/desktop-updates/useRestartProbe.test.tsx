import assert from 'node:assert/strict'

import { afterAll, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { RESTART_IDLE_PROBE } from '../../../shared/mexerica/restart-activity'

const dom = new Window()

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
for (const key of ['window', ...Object.getOwnPropertyNames(dom)])
  if (key === 'window' || !(key in globalThis) || key === 'navigator' || key === 'Event')
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: key === 'window' ? dom : (Reflect.get(dom, key) as unknown),
    })

let states = new Map<string, unknown>()

mock.module('../../lib/agentRuntimeStates', () => ({ getRuntimeStates: () => states }))

const { claimComposerDrafts, saveComposerDraft } =
  await import('../../components/agent/panel/composerDrafts')
const { writeDraft } = await import('../support-chat/draft')
const { keepDesktopOpen, trackDesktopCapture } = await import('./restartActivity')
const { claimUnsavedText, dropUnsavedText, keepUnsavedText } = await import('../unsaved-text/kept')
const { useRestartProbe } = await import('./useRestartProbe')
const { createRoot } = await import('react-dom/client')

function Probe({ active }: { active: boolean }) {
  useRestartProbe(active)

  return null
}

const host = dom.document.createElement('div')

dom.document.body.append(host)
const root = createRoot(host as unknown as HTMLElement)
const render = (active: boolean) => act(() => root.render(createElement(Probe, { active })))

/** What the main process asks: only a page that answers "nothing going on" may be closed. */
const idle = () => !dom.dispatchEvent(new dom.Event(RESTART_IDLE_PROBE, { cancelable: true }))

afterAll(() => act(() => root.unmount()))

test('a page that is not listening is never idle', async () => {
  assert.equal(idle(), false)
  await render(true)
  assert.equal(idle(), true)
  await render(false)
  assert.equal(idle(), false)
  await render(true)
})

test('a Bot replying, waiting for approval or running a job or a command holds the restart', () => {
  for (const state of [
    { state: 'active' },
    { state: 'idle', requestPending: true },
    { state: 'idle', requests: [{ waitId: 'a' }] },
    { state: 'idle', automation: { running: true, pending: [], error: null } },
    { state: 'idle', automation: { running: false, pending: ['next'], error: null } },
    { state: 'idle', tools: [{ id: 'a', terminal: { terminalId: 't', status: 'running' } }] },
  ]) {
    states = new Map([['session', state]])
    assert.equal(idle(), false, JSON.stringify(state))
  }
  states = new Map([['session', { state: 'idle' }]])
  assert.equal(idle(), true)
})

test('a message not sent holds the restart until it is sent or cleared', () => {
  const draft = (text: string) => ({ text, filePaths: [], folderPaths: [] })

  claimComposerDrafts('ana')
  saveComposerDraft('team:chat', draft('half a message'))
  assert.equal(idle(), false)
  saveComposerDraft('team:chat', draft(''))
  assert.equal(idle(), true)
  writeDraft('ana:new', 'help')
  assert.equal(idle(), false)
  writeDraft('ana:new', '')
  assert.equal(idle(), true)
})

test('a document left unsaved holds the restart after its page is closed', () => {
  const key = JSON.stringify(['drive', 'ana', 'team', 'doc', false])

  dom.sessionStorage.setItem(key, JSON.stringify({ draft: { title: 'Hours' }, version: 1 }))
  assert.equal(idle(), false)
  dom.sessionStorage.removeItem(key)
  assert.equal(idle(), true)
})

test('a document left unsaved whose text is on disk lets the app restart', () => {
  const key = JSON.stringify(['drive', 'ana', 'team', 'doc', false])

  dom.sessionStorage.setItem(key, JSON.stringify({ draft: { title: 'Hours' }, version: 1 }))
  claimUnsavedText('ana')
  keepUnsavedText(key, { draft: { title: 'Hours' }, version: 1 })
  assert.equal(idle(), true)
  dropUnsavedText(key)
  assert.equal(idle(), false)
  dom.sessionStorage.removeItem(key)
})

test('text typed in any other field, an open dialog, a recording or a save holds the restart', () => {
  const field = dom.document.createElement('textarea')

  dom.document.body.append(field)
  field.value = 'note'
  field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  assert.equal(idle(), false)
  field.value = ''
  assert.equal(idle(), true)
  const dialog = dom.document.createElement('div')

  dom.document.body.append(dialog)
  for (const role of ['dialog', 'alertdialog']) {
    dialog.setAttribute('role', role)
    assert.equal(idle(), false)
    // A toast, which may stay on screen until it is closed.
    dialog.setAttribute('aria-modal', 'false')
    assert.equal(idle(), true)
    dialog.removeAttribute('aria-modal')
  }
  dialog.remove()
  const track = { readyState: 'live' }

  trackDesktopCapture({ getTracks: () => [track] } as unknown as MediaStream)
  assert.equal(idle(), false)
  track.readyState = 'ended'
  assert.equal(idle(), true)
  const release = keepDesktopOpen()

  assert.equal(idle(), false)
  release()
  assert.equal(idle(), true)
})
