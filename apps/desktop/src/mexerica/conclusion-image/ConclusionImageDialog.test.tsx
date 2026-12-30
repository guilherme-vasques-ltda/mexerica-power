// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({ url: 'https://mexerica.local' })
const shaped: { text: string; direction: string }[] = []
const writes: { 'image/png': Blob }[][] = []
let denyClipboard = false
let holdEncoding = false
let completeEncoding: (() => void) | undefined

const previous = new Map<string, PropertyDescriptor | undefined>()

function setGlobal(key: string, value: unknown) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) setGlobal(key, Reflect.get(dom, key))
}
Object.defineProperty(dom.navigator, 'clipboard', {
  configurable: true,
  value: {
    write: async (items: { 'image/png': Blob }[]) => {
      if (denyClipboard) throw new Error('Clipboard unavailable')
      writes.push(items)
    },
  },
})
const globals = {
  window: dom,
  navigator: dom.navigator,
  ClipboardItem: class {
    'image/png': Blob

    constructor(item: { 'image/png': Blob }) {
      this['image/png'] = item['image/png']
    }
  },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const [key, value] of Object.entries(globals)) setGlobal(key, value)

afterAll(() => {
  for (const [key, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

Object.defineProperty(dom.HTMLCanvasElement.prototype, 'getContext', {
  configurable: true,
  value: () => ({
    direction: 'ltr',
    scale: () => {},
    fillRect: () => {},
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText(text: string) {
      shaped.push({ text, direction: this.direction })
    },
  }),
})
Object.defineProperty(dom.HTMLCanvasElement.prototype, 'toBlob', {
  configurable: true,
  value: (resolve: (blob: Blob) => void) => {
    const blob = new Blob([shaped.at(-1)?.text ?? ''], { type: 'image/png' })

    if (holdEncoding) completeEncoding = () => resolve(blob)
    else resolve(blob)
  },
})

const { ConclusionImageDialog } = await import('./ConclusionImageDialog')
const { createRoot } = await import('react-dom/client')
const { toast } = await import('../../components/ui/toast')

const waitPreview = () => new Promise((resolve) => setTimeout(resolve, 160))

function button(label: string) {
  const found = Array.from(document.querySelectorAll('button')).find(
    (item) => item.textContent?.trim() === label,
  )

  if (!found) throw new Error(`Missing button ${label}`)

  return found
}

test('reviews the generated image, keeps cancellation private and copies only while allowed', async () => {
  const mount = document.createElement('div')

  document.body.append(mount)
  const root = createRoot(mount)
  let closed = 0
  let allowed = true

  const render = async (text: string) => {
    await act(async () =>
      root.render(
        createElement(ConclusionImageDialog, {
          key: text,
          text,
          onClose: () => {
            closed++
          },
          stillAllowed: () => allowed,
        }),
      ),
    )
    await act(waitPreview)
  }

  try {
    await render('آپ کا خلاصہ')
    expect(document.querySelector('img[alt="Preview"]')).not.toBeNull()
    expect(shaped).toContainEqual({ text: 'آپ کا خلاصہ', direction: 'rtl' })
    await act(async () => button('Cancel').click())
    expect(closed).toBe(1)
    expect(writes).toHaveLength(0)
    await render('Entregue em dois dias.')
    allowed = false
    await act(async () => button('Copy image').click())
    expect(writes).toHaveLength(0)
    allowed = true
    const errors: string[] = []
    const original = toast.error

    toast.error = (title) => {
      errors.push(title)
    }
    try {
      denyClipboard = true
      await act(async () => button('Copy image').click())
      expect(errors).toEqual(['Could not copy image'])
      expect(closed).toBe(1)
      expect(writes).toHaveLength(0)
      denyClipboard = false
      await act(async () => button('Copy image').click())
      expect(writes[0]?.[0]?.['image/png'].type).toBe('image/png')
      expect(closed).toBe(2)
    } finally {
      toast.error = original
      denyClipboard = false
    }
    await render('Texto '.repeat(140))
    expect(button('Copy image').disabled).toBe(true)
    await render('Veja o https://example.com/account')
    expect(button('Copy image').disabled).toBe(true)
  } finally {
    await act(async () => root.unmount())
    mount.remove()
  }
})

test('an edit hides the old preview and a late encoder cannot replace the new one', async () => {
  const mount = document.createElement('div')

  document.body.append(mount)
  const root = createRoot(mount)
  const writesBefore = writes.length

  async function type(text: string) {
    const field = document.querySelector('textarea')
    const setValue = Object.getOwnPropertyDescriptor(
      dom.HTMLTextAreaElement.prototype,
      'value',
    )?.set

    if (!field || !setValue) throw new Error('Missing editor')

    await act(async () => {
      setValue.call(field, text)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  }

  try {
    await act(async () =>
      root.render(
        createElement(ConclusionImageDialog, {
          text: 'Primeira versão',
          onClose: () => {},
          stillAllowed: () => true,
        }),
      ),
    )
    await act(waitPreview)
    const first = document.querySelector('img[alt="Preview"]')?.getAttribute('src')

    expect(first).toBeTruthy()
    expect(button('Copy image').disabled).toBe(false)
    holdEncoding = true
    await type('Versão em revisão')
    expect(document.querySelector('img[alt="Preview"]')).toBeNull()
    expect(button('Copy image').disabled).toBe(true)
    await act(waitPreview)
    expect(completeEncoding).toBeDefined()

    holdEncoding = false
    await type('Segunda versão')
    await act(waitPreview)
    const latest = document.querySelector('img[alt="Preview"]')?.getAttribute('src')

    expect(latest).toBeTruthy()
    expect(latest).not.toBe(first)
    await act(async () => completeEncoding?.())
    expect(document.querySelector('img[alt="Preview"]')?.getAttribute('src')).toBe(latest)
    await act(async () => button('Copy image').click())
    expect(writes).toHaveLength(writesBefore + 1)
    expect(await writes.at(-1)?.[0]?.['image/png'].text()).toBe('Segunda versão')
  } finally {
    holdEncoding = false
    completeEncoding = undefined
    await act(async () => root.unmount())
    mount.remove()
  }
})
