// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { ReactNode } from 'react'

export async function renderUi<T>(
  component: ReactNode,
  run: (ui: {
    body: Window['document']['body']
    click: (label: string) => Promise<void>
    render: (node: ReactNode) => Promise<void>
  }) => Promise<T>,
  request?: (channel: string, team: string, input: unknown) => Promise<unknown>,
  prepare?: () => void,
) {
  const dom = new Window()
  const api = request ? { projectWorkspace: request } : {}
  const values = {
    window: Object.assign(dom, { api }),
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Element: dom.Element,
    Node: dom.Node,
    Event: dom.Event,
    PointerEvent: dom.PointerEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const descriptors = new Map(
    Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = async (node: ReactNode) => {
    await act(async () => {
      root.render(node)
      await Promise.resolve()
      await Promise.resolve()
    })
  }

  try {
    prepare?.()
    await render(component)

    return await run({
      body: dom.document.body,
      render,
      click: async (label) => {
        const button = [...dom.document.querySelectorAll('button')].find(
          (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
        )

        if (!button) throw new Error(`button not found: ${label}`)
        await act(async () => {
          button.click()
          await Promise.resolve()
          await Promise.resolve()
        })
      },
    })
  } finally {
    await act(async () => {
      root.unmount()
      await Promise.resolve()
    })
    await dom.happyDOM.close()
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
}
