// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, describe, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentMessageReply } from '../../api'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { QuoteJumpContext } = await import('./jumpToMessage')
const { QuoteBanner } = await import('./QuoteBanner')
const { useConversationQuote } = await import('./useConversationQuote')
const { ReplyQuote } = await import('../../components/agent/panel/ReplyQuote')

afterEach(() => {
  document.body.innerHTML = ''
})

describe('QuoteBanner & useConversationQuote', () => {
  test('renders author, stripped markdown excerpt, and triggers onCancel', async () => {
    const mount = document.createElement('div')

    document.body.append(mount)
    const root = createRoot(mount)
    let cancelled = 0

    await act(async () => {
      root.render(
        createElement(QuoteBanner, {
          quote: {
            id: 'm1',
            authorName: 'Assistant',
            text: 'Check [Docs](https://example.com) first',
          },
          onCancel: () => {
            cancelled += 1
          },
        }),
      )
    })

    expect(mount.textContent).toContain('Quoting Assistant')
    expect(mount.textContent).toContain('Check Docs first')
    expect(mount.textContent).not.toContain('https://example.com')

    const toggle = mount.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')

    assert.ok(toggle)
    await act(async () => toggle.click())
    expect(mount.textContent).toContain('Check [Docs](https://example.com) first')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await act(async () => toggle.click())
    expect(mount.textContent).not.toContain('https://example.com')
    expect(cancelled).toBe(0)

    const cancelBtn = mount.querySelector<HTMLButtonElement>('button[aria-label="Cancel quote"]')

    assert.ok(cancelBtn)
    await act(async () => {
      cancelBtn.click()
    })
    assert.equal(cancelled, 1)

    await act(async () => root.unmount())
  })

  test('a whole reply can be expanded, and quoted words never read as its author’s', async () => {
    const mount = document.createElement('div')

    document.body.append(mount)
    const root = createRoot(mount)
    const quote = { id: 'm1', authorName: 'Mei', text: '> João disse\n> Preço aprovado.' }

    await act(async () =>
      root.render(createElement(QuoteBanner, { quote, wholeMessage: true, onCancel: () => {} })),
    )
    expect(mount.textContent).toBe('Excerpt quoted by Mei“João disse Preço aprovado.”')
    expect(mount.querySelector('button[aria-label="Cancel reply"]')).not.toBeNull()
    await act(async () =>
      mount.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click(),
    )
    expect(mount.textContent).toContain(quote.text)

    await act(async () =>
      root.render(createElement(ReplyQuote, { reply: quote, mine: false, standalone: true })),
    )
    expect(mount.textContent).toContain('Excerpt quoted by Mei“João disse Preço aprovado.”')
    await act(async () =>
      root.render(
        createElement(QuoteBanner, {
          quote: { ...quote, text: `${'a'.repeat(499)}…` },
          onCancel: () => {},
        }),
      ),
    )
    expect(mount.textContent).toContain('Only the first 500 characters')
    await act(async () => root.unmount())
  })

  test('useConversationQuote isolates per session, handles Escape, and restores on failed send', async () => {
    const mount = document.createElement('div')
    const composer = document.createElement('div')
    const editor = document.createElement('div')

    editor.setAttribute('contenteditable', 'true')
    composer.append(editor)
    document.body.append(mount, composer)

    let sendResult: boolean | Promise<boolean> = false
    let lastOnSendFailed: (() => void) | undefined
    const sentPayloads: { text: string; replyTo?: AgentMessageReply }[] = []
    let hookState: ReturnType<typeof useConversationQuote> | null = null

    function Harness({
      sessionId,
      fallbackAuthorName,
    }: {
      sessionId: string
      fallbackAuthorName?: string
    }) {
      hookState = useConversationQuote({
        sessionId,
        readOnly: false,
        composerEl: composer,
        fallbackAuthorName,
        onSend: (...args) => {
          const [text, , , , , replyTo, onSendFailed] = args

          sentPayloads.push({ text, replyTo })
          lastOnSendFailed = onSendFailed

          return sendResult
        },
      })

      return null
    }

    const root = createRoot(mount)

    await act(async () => {
      root.render(createElement(Harness, { sessionId: 's1' }))
    })

    await act(async () => {
      hookState?.handleQuoteSelection({
        messageId: 'm-1',
        authorName: 'Assistant',
        text: 'Quoted line',
      })
    })
    assert.equal(hookState?.activeQuote?.id, 'm-1')

    // Switching to s2 keeps s1's quote isolated.
    await act(async () => {
      root.render(createElement(Harness, { sessionId: 's2' }))
    })
    assert.equal(hookState?.activeQuote, null)

    // Back to s1 still has the quote.
    await act(async () => {
      root.render(createElement(Harness, { sessionId: 's1' }))
    })
    assert.equal(hookState?.activeQuote?.id, 'm-1')

    // Failed async send restores the quote.
    sendResult = Promise.resolve(false)
    await act(async () => {
      await hookState?.sendWithQuote('follow up', [])
    })
    assert.equal(hookState?.activeQuote?.id, 'm-1')

    // Accepted send clears the quote, and async failure after sync `true` restores it.
    sendResult = true
    await act(async () => {
      hookState?.sendWithQuote('follow up', [])
    })
    assert.equal(hookState?.activeQuote, null)
    expect(sentPayloads.at(-1)?.replyTo).toEqual({
      id: 'm-1',
      authorName: 'Assistant',
      text: 'Quoted line',
    })
    assert.ok(lastOnSendFailed)
    await act(async () => {
      lastOnSendFailed?.()
    })
    assert.equal(hookState?.activeQuote?.id, 'm-1')

    // Fallback author uses Bot title when provided.
    await act(async () => {
      root.render(createElement(Harness, { sessionId: 'bot-1', fallbackAuthorName: 'FinOps Bot' }))
    })
    await act(async () => {
      hookState?.handleQuoteSelection({
        messageId: 'm-bot',
        authorName: '',
        text: 'Bot reply excerpt',
      })
    })
    assert.equal(hookState?.activeQuote?.authorName, 'FinOps Bot')
    await act(async () => {
      root.render(createElement(Harness, { sessionId: 's1' }))
    })

    // Escape clears active quote.
    await act(async () => {
      hookState?.handleQuoteSelection({
        messageId: 'm-2',
        authorName: 'Mei',
        text: 'Another line',
      })
    })
    assert.equal(hookState?.activeQuote?.id, 'm-2')
    await act(async () => {
      hookState?.handleComposerKeyDown({
        key: 'Escape',
        defaultPrevented: false,
      } as unknown as React.KeyboardEvent)
    })
    assert.equal(hookState?.activeQuote, null)

    await act(async () => root.unmount())
  })

  test('ReplyQuote invokes scoped QuoteJumpContext and carries data-quote-ignore', async () => {
    const mount = document.createElement('div')

    document.body.append(mount)
    const root = createRoot(mount)
    const jumped: string[] = []

    await act(async () => {
      root.render(
        createElement(
          QuoteJumpContext.Provider,
          { value: (id: string) => jumped.push(id) },
          createElement(ReplyQuote, {
            reply: { id: 'orig-9', authorName: 'Mei', text: 'Original post' },
            mine: false,
          }),
        ),
      )
    })

    const btn = mount.querySelector<HTMLButtonElement>('button')

    assert.ok(btn)
    assert.equal(btn.hasAttribute('data-quote-ignore'), true)
    assert.equal(btn.getAttribute('aria-label'), null)
    assert.ok(btn.querySelector('.sr-only')?.textContent?.includes('Jump to original message'))
    assert.ok(btn.textContent?.includes('Mei'))
    assert.ok(btn.textContent?.includes('Original post'))

    await act(async () => {
      btn.click()
    })
    expect(jumped).toEqual(['orig-9'])

    await act(async () => root.unmount())
  })
})
