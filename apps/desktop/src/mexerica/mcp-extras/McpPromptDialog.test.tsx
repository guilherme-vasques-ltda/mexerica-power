import { describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

await import('../../i18n')
const dom = new Window({ url: 'https://prompt.test/' })

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}

const getCalls: { serverId: string; promptName: string; args: Record<string, string> }[] = []

Object.assign(dom, {
  api: {
    mexericaGetMcpPrompt: async (
      _sessionId: string,
      _teamId: string,
      serverId: string,
      promptName: string,
      args: Record<string, string>,
    ) => {
      getCalls.push({ serverId, promptName, args })

      return {
        text: `Expanded review for PR #${args.pr}`,
        omitted: 1,
        truncated: true,
      }
    },
  },
})

const { McpPromptDialog } = await import('./McpPromptDialog')
const { createRoot } = await import('react-dom/client')

describe('McpPromptDialog', () => {
  test('validates required args, previews prompt with omitted/truncated notices, and inserts without auto-send', async () => {
    getCalls.length = 0
    const host = document.createElement('div') as unknown as HTMLElement

    document.body.append(host as never)
    const root = createRoot(host)
    const inserted: string[] = []

    await act(async () => {
      root.render(
        createElement(McpPromptDialog, {
          prompt: {
            serverId: 'a'.repeat(24),
            serverName: 'github',
            name: 'review-pr',
            title: 'Review PR',
            description: 'Inspect diff',
            arguments: [{ name: 'pr', title: 'PR Number', required: true }],
          },
          sessionId: 'sess-1',
          teamId: 'b'.repeat(24),
          onClose: () => undefined,
          onInsert: (text) => inserted.push(text),
        }),
      )
    })

    // Required arg empty: clicking Preview shows validation error and does not call API
    const previewBtn = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Preview',
    )!

    await act(async () => {
      previewBtn.click()
    })
    expect(getCalls).toHaveLength(0)
    expect(document.body.querySelector('[role="alert"]')?.textContent).toBeTruthy()

    // Fill required arg and click Preview
    const input = document.body.querySelector('input') as HTMLInputElement

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      setter?.call(input, '123')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })

    await act(async () => {
      previewBtn.click()
    })
    await act(async () => new Promise((r) => setTimeout(r, 20)))

    expect(getCalls).toEqual([
      { serverId: 'a'.repeat(24), promptName: 'review-pr', args: { pr: '123' } },
    ])
    expect(document.body.textContent).toContain('Expanded review for PR #123')
    expect(document.body.textContent).toContain('Non-text blocks omitted: 1')
    expect(document.body.textContent).toContain('truncated to 20,000')
    expect(inserted).toEqual([])

    const insertBtn = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Insert into message',
    )!

    await act(async () => {
      insertBtn.click()
    })
    expect(inserted).toEqual(['Expanded review for PR #123'])

    await act(async () => root.unmount())
    host.remove()
  })
})
