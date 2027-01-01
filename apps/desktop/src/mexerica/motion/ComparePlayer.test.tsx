import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'

import { parseProduction } from './production'
import { sambaPlan } from './samba'

import type { Cut } from './media/cut'
import type { Production } from './production'
import type { WorkingCut } from './revision'
import type { ReviewPlayback } from '../video-review/frames'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')

const { createRoot } = await import('react-dom/client')
const { ComparePlayer } = await import('./ComparePlayer')

function buttonsIn(container: HTMLElement) {
  return (label: string) => {
    const button = Array.from(container.querySelectorAll('button')).find(
      (el) => (el.getAttribute('aria-label') || el.textContent) === label,
    )

    assert.ok(button, label)

    return act(() => button.click())
  }
}

test('A/B switches artwork on one running clock and stops at the transition without changing scenes', async () => {
  const container = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(container)
  const before = sambaPlan()
  const plan = sambaPlan({
    estilo: 'samba',
    textos: { plano02: '300 | CAMISETAS | AINDA PRA HOJE?' },
  })
  const draws: [number, Production][] = []
  const paint = (_: HTMLCanvasElement, at: number, _playing: boolean, edit: Production) => {
    draws.push([at, edit])

    return false
  }
  const cut = {
    paint,
    pause: mock(),
    audio: 'blob:local',
    shortVoices: new Map(),
  } as unknown as Cut
  const onScene = mock()
  const click = buttonsIn(container)
  const playback = createRef<ReviewPlayback>()

  try {
    await act(() =>
      root.render(
        <ComparePlayer
          before={before}
          plan={plan}
          cut={cut}
          scene={1}
          onScene={onScene}
          jump={{ at: 2 }}
          playback={playback}
        />,
      ),
    )
    await click('Compare versions')
    assert.equal(playback.current?.source?.()?.key, plan)
    assert.match(playback.current?.source?.()?.label ?? '', /After$/u)
    const audio = container.querySelector('audio')

    assert.ok(audio)
    const play = mock(() => Promise.resolve())

    audio.play = play
    const events = onScene.mock.calls.length

    await click('Play')
    assert.equal(audio.currentTime, 0.6)
    audio.currentTime = 1.6
    await click('A · Before')
    assert.equal(playback.current?.source?.()?.key, before)
    assert.match(playback.current?.source?.()?.label ?? '', /Before$/u)
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    assert.deepEqual(draws.at(-1), [1.6, before])
    audio.currentTime = 2.4
    await click('B · After')
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    assert.deepEqual(draws.at(-1), [2.4, plan])
    assert.equal(play.mock.calls.length, 1)
    audio.currentTime = 3.3
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    assert.equal(draws.at(-1)?.[0], 3.275)
    assert.equal(onScene.mock.calls.length, events)
    assert.ok(container.querySelector('button[aria-label="Play"]'))
  } finally {
    await act(() => root.unmount())
  }
})

test('the Bot clip preview leaves the local scene and its files alone until apply', async () => {
  const input = { estilo: 'samba', textos: { plano02: '300 | PEÇAS | PRA HOJE?' } }
  const offer = { id: 'proposal', block: '', input, plan: sambaPlan(input) }
  const current = { plan: sambaPlan(), files: new Map([['voz', new Blob(['voice'])]]) }
  const initial = structuredClone(current.plan)
  const shown: string[] = []
  const paint = (_: HTMLCanvasElement, _time: number, _playing: boolean, p: Production) => {
    shown.push(p.cenas[1].texto)

    return false
  }
  const cut = { paint, pause: mock(), missing: [], shortVoices: new Map() }

  void mock.module('./useCut', () => ({ useCut: () => ({ cut }) }))
  void mock.module('./SambaTemplate', () => ({ SambaButton: () => null }))
  const { ReviewOffer } = await import('./ReviewOffer')
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)
  const accepted: WorkingCut[] = []
  const comparing = mock()
  const click = buttonsIn(document.body)

  try {
    await act(() =>
      root.render(
        <ReviewOffer
          offer={offer}
          current={current}
          accept={(p) => accepted.push(p)}
          dismiss={mock()}
          active
          busy={false}
          onCompare={comparing}
        />,
      ),
    )
    await click('Compare versions')
    assert.equal(shown.at(-1), offer.plan.cenas[1].texto)
    await click('A · Before')
    assert.equal(shown.at(-1), initial.cenas[1].texto)
    await click('Close modal')
    assert.deepEqual(comparing.mock.calls, [[true], [false]])
    assert.equal(accepted.length, 0)
    assert.deepEqual(current.plan, initial)
    await click('Apply script')
    assert.equal(accepted[0].plan.cenas[1].texto, offer.plan.cenas[1].texto)
    assert.equal(accepted[0].files.get('voz'), current.files.get('voz'))
    assert.deepEqual(current.plan, initial)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})

test('a selected three-frame cut opens on its difference and can be stepped before applying', async () => {
  const input = {
    objetivo: 'Two looks',
    formato: '9:16',
    segundos: 2,
    ativos: [{ id: 'clip', tipo: 'video' }],
    cenas: [
      { id: 'a', objetivo: 'First', inicio: 0, fim: 1, ativos: ['clip'] },
      { id: 'b', objetivo: 'Second', inicio: 1, fim: 2, ativos: ['clip'], corte: 1 },
    ],
  }
  const current = { plan: parseProduction(input), files: new Map() }

  input.cenas[0].fim = 1.1
  input.cenas[1].inicio = 1.1
  input.cenas[1].corte = 1.1
  const offer = { id: 'move', block: '', input, plan: parseProduction(input) }
  const draws: [number, number][] = []
  const paint = (_: HTMLCanvasElement, at: number, _playing: boolean, p: Production) => {
    draws.push([at, p.cenas[0].fim])

    return false
  }
  const cut = { paint, pause: mock(), missing: [], shortVoices: new Map() }

  void mock.module('./useCut', () => ({ useCut: () => ({ cut }) }))
  const { ReviewOffer } = await import('./ReviewOffer')
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)
  const click = buttonsIn(document.body)
  const accept = mock()

  try {
    await act(() =>
      root.render(
        <ReviewOffer
          offer={offer}
          current={current}
          accept={accept}
          dismiss={mock()}
          active
          busy={false}
          onCompare={mock()}
        />,
      ),
    )
    assert.ok(!container.textContent?.includes('Compare versions'))
    const checkbox = container.querySelector<HTMLElement>('input[type=checkbox]')

    assert.ok(checkbox)
    await act(() => checkbox.click())
    await click('Compare versions')
    assert.deepEqual(draws.at(-1), [31 / 30, 1.1])
    await click('Previous frame')
    assert.deepEqual(draws.at(-1), [1, 1.1])
    await click('A · Before')
    assert.deepEqual(draws.at(-1), [1, 1])
    await click('Next frame')
    assert.deepEqual(draws.at(-1), [31 / 30, 1])
    await click('Close modal')
    assert.equal(accept.mock.calls.length, 0)
    assert.equal(current.plan.cenas[0].fim, 1)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
