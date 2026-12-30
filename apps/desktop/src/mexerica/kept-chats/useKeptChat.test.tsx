import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'

import type { Root } from 'react-dom/client'

const dom = new Window()

Object.assign(globalThis, { window: dom, document: dom.document, IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(dom, {
  api: {
    mexericaKeptChat: async () => [{ id: 'm', role: 'user', text: 'jabuticaba' }],
    mexericaChatOpened: () => {},
  },
})

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { atlasError } = await import('../../api/errors')
const { useKeptChat } = await import('./keptChats')
let root: Root | undefined

function Chat({ error }: { error: unknown }) {
  const kept = useKeptChat('t1', 'a', { loaded: false, error, visible: true })

  return <p>{kept?.[0]?.text ?? 'nada'}</p>
}

afterEach(async () => act(async () => root?.unmount()))

test('a failing server leaves the copy on screen; a refusal takes it, also while asking again', async () => {
  const place = dom.document.createElement('div')
  const client = new QueryClient()
  const show = async (error: unknown) => {
    await act(async () =>
      root!.render(
        <QueryClientProvider client={client}>
          <Chat error={error} />
        </QueryClientProvider>,
      ),
    )
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

    return place.textContent
  }

  root = createRoot(place as unknown as HTMLElement)
  assert.equal(await show(null), 'jabuticaba')
  assert.equal(await show(atlasError({ message: 'Internal server error' })), 'jabuticaba')
  assert.equal(await show(atlasError({ code: 'forbidden', message: 'No' })), 'nada')
  assert.equal(await show(null), 'nada')
})
