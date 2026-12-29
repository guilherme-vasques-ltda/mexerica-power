import { expect, mock, test } from 'bun:test'
import { QueryClientProvider } from '@tanstack/react-query'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { queryClient } from '../../../lib/query/client'

import type { ReactNode } from 'react'

mock.module('../use-voice', () => ({ useVoiceCapabilities: () => ({ relay: { requests: true } }) }))
mock.module('../../../components/Modal', () => ({
  Modal: ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
    <div role="dialog">
      {children}
      {footer}
    </div>
  ),
}))
const { VoiceRequests } = await import('./VoiceRequests')

test('a reopened conversation shows each receipt and opens only the stored result', async () => {
  const dom = new Window()
  const base = { callId: 'call', at: '2030-01-01T10:20:00.000Z' }
  const get = mock(async () => ({
    requests: [
      { ...base, id: 'one', preview: 'Confira o estoque', state: 'queued' },
      { ...base, id: 'two', preview: 'Confira o estoque', state: 'received' },
      {
        ...base,
        id: 'three',
        preview: 'Liste os pedidos',
        state: 'result',
        answer: 'Há 8 caixas.',
      },
    ],
  }))
  const globals: Record<string, unknown> = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const key of Object.getOwnPropertyNames(dom))
    if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  Object.assign(dom, { api: {} })
  const root = createRoot(dom.document.body as unknown as HTMLElement)
  const click = (text: string) =>
    [...dom.document.querySelectorAll('button')]
      .find((button) => button.textContent === text)
      ?.click()

  try {
    const render = () =>
      root.render(
        <QueryClientProvider client={queryClient}>
          <VoiceRequests userId="owner" teamId="team" sessionId="work" />
        </QueryClientProvider>,
      )

    await act(render)
    expect(dom.document.body.textContent).not.toContain('Requests from the call')
    Object.assign(dom, { api: { mexericaVoiceRequests: get } })
    await act(render)
    expect(get).not.toHaveBeenCalled()
    await act(() => click('Requests from the call'))
    await act(async () => {
      await Bun.sleep(50)
    })
    const body = () => dom.document.body.textContent

    expect(get).toHaveBeenCalledWith('work', 'team')
    expect(body()).toContain('Queued')
    expect(body()).toContain('Delivered')
    expect(body()).toContain('Response')
    expect(body()).not.toContain('Há 8 caixas.')
    expect(dom.document.querySelectorAll('[aria-expanded]')).toHaveLength(1)
    await act(() => click('View result'))
    expect(body()).toContain('Há 8 caixas.')
    expect(get).toHaveBeenCalledTimes(1)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
  }
})
