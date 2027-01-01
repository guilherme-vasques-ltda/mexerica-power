import { afterEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useRef } from 'react'

const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})
const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { usePhraseCompletion } = await import('./usePhraseCompletion')
const { setBroadcastMode } = await import('../broadcast-mode/broadcastStore')
const { clearPhrases, forgetAllPhrases, knownPhrases, learnPhrase, PHRASES_KEY, setPhrasesOn } =
  await import('./store')

const phrase = 'Me manda o resumo da semana'
let close = () => {}

afterEach(async () => {
  await act(async () => close())
  dom.localStorage.clear()
})

async function composer(account = 'ana') {
  const host = document.createElement('div')
  const root = createRoot(host)
  let sends = 0
  let accept: boolean | Promise<boolean> = true
  let submit = (): unknown => undefined
  let leaked: string[] = []

  document.body.append(host)
  function Editor() {
    const ref = useRef<HTMLDivElement>(null)
    const readText = () => ref.current?.textContent ?? ''
    const composingRef = useRef(false)
    const phrases = usePhraseCompletion({ ref, composingRef, readText }, true)
    const send = phrases.learning(() => {
      sends += 1

      return accept
    })

    submit = () => {
      const result = send(readText(), [])

      ref.current?.replaceChildren()

      return result
    }

    return (
      <div onKeyDown={(event) => leaked.push(event.key)}>
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          onKeyDown={(event) => {
            phrases.onKeyDown(event)
          }}
        />
      </div>
    )
  }
  await act(async () =>
    root.render(
      <CurrentUserContext.Provider value={{ id: account } as never}>
        <Editor />
      </CurrentUserContext.Provider>,
    ),
  )
  close = () => {
    root.unmount()
    host.remove()
  }
  const el = host.querySelector<HTMLElement>('[contenteditable]')!
  const caretToEnd = () => {
    const range = document.createRange()

    range.selectNodeContents(el)
    range.collapse(false)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  }
  const change = (text: string) =>
    act(async () => {
      el.append(text)
      caretToEnd()
      await dom.happyDOM.waitUntilComplete()
    })
  const event = (name: string) =>
    el.dispatchEvent(new dom.Event(name, { bubbles: true }) as unknown as Event)

  // As the browser does it: the text enters at the caret, between the two events of typing.
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    value: (_command: string, _ui: boolean, text: string) => {
      event('beforeinput')
      el.append(text)
      caretToEnd()
      event('input')

      return true
    },
  })

  return {
    el,
    sends: () => sends,
    refuse: () => {
      accept = false
    },
    submit: () =>
      act(async () => {
        await submit()
      }),
    put: change,
    async type(text: string, paste = false) {
      if (paste) event('paste')
      event('beforeinput')
      el.append(text)
      event('input')
      await change('')
    },
    async key(key: string, init: KeyboardEventInit = {}) {
      const press = new dom.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      } as never)

      leaked = []
      await act(async () => {
        el.dispatchEvent(press as unknown as Event)
        await dom.happyDOM.waitUntilComplete()
      })

      return { taken: press.defaultPrevented, leaked: leaked.length > 0 }
    },
  }
}

test('what the person types and sends twice finishes the third time, and is never sent by accepting', async () => {
  const box = await composer()

  for (const _ of [1, 2]) {
    await box.type(phrase)
    await box.submit()
  }
  await box.type('me manda')
  expect(box.el.dataset.phrase).toBe(' o resumo da semana')
  // The grey text is not in the draft.
  expect(box.el.textContent).toBe('me manda')
  expect((await box.key('Tab', { shiftKey: true })).taken).toBe(false)
  expect((await box.key('Tab')).taken).toBe(true)
  expect(box.el.textContent).toBe('me manda o resumo da semana')
  expect(box.el.dataset.phrase).toBeUndefined()
  expect(box.sends()).toBe(2)
  // With nothing in grey, Tab goes on to the next control.
  expect((await box.key('Tab')).taken).toBe(false)
  await box.submit()
  expect(knownPhrases('ana')).toMatchObject([{ uses: 3 }])
})

test('Esc puts it away until the box is empty, and does not reach the screen behind', async () => {
  learnPhrase('ana', phrase)
  learnPhrase('ana', phrase)
  const box = await composer()

  await box.type('me manda')
  expect(await box.key('Escape')).toEqual({ taken: true, leaked: false })
  await box.type(' o')
  expect(box.el.dataset.phrase).toBeUndefined()
  expect((await box.key('Escape')).taken).toBe(false)
  await box.submit()
  await box.type('me manda')
  expect(box.el.dataset.phrase).toBe(' o resumo da semana')
  expect((await box.key('ArrowLeft')).taken).toBe(false)
  expect((await box.key('ArrowRight')).taken).toBe(true)
  await box.submit()
  // From right to left, forward is the other arrow.
  box.el.style.direction = 'rtl'
  await box.type('me manda')
  expect((await box.key('ArrowRight')).taken).toBe(false)
  expect((await box.key('ArrowLeft')).taken).toBe(true)
})

test('nothing is suggested, nor completed by Tab, while the screen is shared', async () => {
  learnPhrase('ana', phrase)
  learnPhrase('ana', phrase)
  const box = await composer()

  await box.type('Me manda')
  expect(box.el.dataset.phrase).toBe(' o resumo da semana')
  await act(async () => setBroadcastMode(true))
  expect(box.el.dataset.phrase).toBeUndefined()
  expect((await box.key('Tab')).taken).toBe(false)
  expect(box.el.textContent).toBe('Me manda')
  await act(async () => setBroadcastMode(false))
  expect(box.el.dataset.phrase).toBe(' o resumo da semana')
})

test('pasted, restored or suggested text is not learned, nor what was refused', async () => {
  const box = await composer()

  for (const _ of [1, 2, 3]) {
    await box.type(phrase, true)
    await box.type(' agora')
    await box.submit()
    await new Promise((resolve) => setTimeout(resolve, 5))
    await box.put(phrase)
    await box.type(' hoje')
    await box.submit()
    await box.put(phrase)
    await box.submit()
  }
  box.refuse()
  for (const _ of [1, 2]) {
    await box.type('Pode revisar o texto')
    await box.submit()
  }
  expect(dom.localStorage.getItem(PHRASES_KEY)).toBeNull()
})

test('each account has its own; off neither learns nor shows; erasing and signing out empty the storage', async () => {
  const known = (account: string) => knownPhrases(account).length

  for (const _ of [1, 2]) learnPhrase('ana', phrase)
  expect([known('ana'), known('bia')]).toEqual([1, 0])
  setPhrasesOn('ana', false)
  expect(known('ana')).toBe(0)
  for (const _ of [1, 2]) learnPhrase('ana', 'Pode revisar o texto')
  setPhrasesOn('ana', true)
  expect(known('ana')).toBe(1)
  forgetAllPhrases('ana')
  expect(dom.localStorage.getItem(PHRASES_KEY)).toBe('{}')
  for (const _ of [1, 2]) learnPhrase('ana', phrase)
  clearPhrases()
  expect(dom.localStorage.getItem(PHRASES_KEY)).toBe('{}')
  for (const _ of [1, 2]) learnPhrase('ana', 'minha senha é girassol amarelo')
  expect(dom.localStorage.getItem(PHRASES_KEY)).toBe('{}')
})
