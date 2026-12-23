import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({ url: 'http://localhost/' })
const asked: string[] = []

Object.assign(dom, {
  api: {
    mexericaMcpSiteIcon: async (address: string) => {
      asked.push(address)

      return address.includes('icon') ? 'data:image/png;base64,c2l0ZQ==' : null
    },
  },
})
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
})
const { createRoot } = await import('react-dom/client')
const { McpCardLogo } = await import('./McpCardLogo')

async function imageOf(props: { address: string; picked?: string }) {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(McpCardLogo, {
        card: { rows: [{ principal: props.address }], icon: props.picked },
      }),
    )
  })
  await act(() => new Promise<void>((done) => setTimeout(done, 30)))
  const image = host.querySelector('img')?.getAttribute('src') ?? null

  await act(async () => root.unmount())

  return image
}

test('a server added by address shows the picked icon, the official logo, its site icon or the plug', async () => {
  const picked = 'data:image/png;base64,cGlja2Vk'

  assert.equal(await imageOf({ address: 'https://rankagents.app/mcp', picked }), picked)
  assert.match((await imageOf({ address: 'https://rankagents.app/mcp' })) ?? '', /rankagents/u)
  assert.deepEqual(asked, [], 'neither one asks the site')
  assert.equal(
    await imageOf({ address: 'https://icon.example.com/mcp' }),
    'data:image/png;base64,c2l0ZQ==',
  )
  assert.equal(await imageOf({ address: 'https://plain.example.com/mcp' }), null)
  assert.equal(asked.length, 2)
})
