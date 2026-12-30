import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PrivatePage, PrivatePageList } from '../../../shared/mexerica/page-library'

const dom = new Window()
const asked: (string | undefined)[] = []
const links: unknown[][] = []
const nextPage = 'older'
let failNext = true
const page: PrivatePage = {
  teamId: 'team-a',
  botId: 'agent-a',
  artifactId: 'briefing',
  agentName: 'Operações',
  title: 'Briefing da semana',
  version: 2,
  fileId: 'file-a',
  sha256: 'revision',
  createdAt: '2026-12-28T00:00:00.000Z',
  canComment: true,
}

Object.assign(dom, {
  api: new Proxy(
    {
      mexericaPages: async ({ after }: { after?: string }): Promise<PrivatePageList> => {
        asked.push(after)

        if (!after) return { pages: [page], next: nextPage }
        if (failNext) throw new Error('Connection interrupted')

        return {
          pages: [{ ...page, artifactId: 'orcamento', title: 'Orçamento anual', fileId: 'file-b' }],
        }
      },
      mexericaBotPageLink: async (...args: unknown[]) => {
        links.push(args)

        return 'https://app.example.test/mexerica-storage/objects/test'
      },
    },
    { get: (api, name) => Reflect.get(api, name) ?? (() => Promise.resolve(null)) },
  ),
})
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IntersectionObserver: dom.IntersectionObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { previewFor } = await import('../prototypes/reference')
const { PrivatePages } = await import('./PrivatePages')

const update = async () => act(async () => Bun.sleep(25))

test('continues a query beyond the first batch, pauses on error and opens the exact result', async () => {
  queryClient.setDefaultOptions({ queries: { retry: false } })
  const opened: string[] = []
  const box = document.createElement('div')

  document.body.append(box)
  const root = createRoot(box)

  try {
    await act(async () =>
      root.render(
        <PrivatePages
          teamId={page.teamId}
          userId="owner"
          onOpen={(url) => {
            opened.push(url)

            return true
          }}
        />,
      ),
    )
    await update()
    expect(box.textContent).toContain(page.title)
    expect(asked).toEqual([undefined])
    const input = box.querySelector('input')!

    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'orcamento operacoes',
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await act(async () => Bun.sleep(225))
    await update()
    expect(asked).toEqual([undefined, nextPage])
    expect(box.textContent).toContain('Could not load your pages.')
    expect(box.textContent).not.toContain('Nothing matches.')

    failNext = false
    const retry = box.querySelector('button')

    expect(retry).toBeDefined()
    await act(async () => retry?.click())
    await update()

    expect(box.textContent).toContain('Orçamento anual')
    expect(box.textContent).not.toContain('Briefing da semana')
    expect(input.value).toBe('orcamento operacoes')
    const result = box.querySelector('li button')

    expect(result).toBeDefined()
    await act(async () => (result as HTMLButtonElement).click())

    expect(links).toEqual([[page.teamId, page.botId, 'orcamento', 2, 'file-b']])
    expect(opened).toHaveLength(1)
    expect(previewFor(page.teamId, opened[0]!)).toMatchObject({
      artifactId: 'orcamento',
      version: 2,
      fileId: 'file-b',
    })
    expect(previewFor('team-b', opened[0]!)).toBeNull()
  } finally {
    await act(async () => root.unmount())
    queryClient.clear()
    box.remove()
  }
})
