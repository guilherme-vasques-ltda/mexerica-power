import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import cases from '../../../../packages/code-detect/src/cases.json'

// ?theme=light, ?off (as before), ?set=code|plain|stream, ?from=0&to=4, ?name=<a case>.
// A page script may set `window.previewText` to look at one message.
const params = new URLSearchParams(location.search)

localStorage.setItem('nuphos.locale', 'pt-BR')
localStorage.setItem('mexerica.detectCode', params.has('off') ? 'off' : 'on')
if (params.get('theme') === 'light') document.documentElement.classList.add('light')

const { UserMessage } = await import('../../src/components/agent/panel/UserMessage')
const { MessageResponse } = await import('../../src/components/agent/MessageResponse')
const { useCodeFences } = await import('../../src/mexerica/code-detect/preference')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')

const set = params.get('set') ?? 'code'
const own = (window as { previewText?: string }).previewText
const all = set === 'plain' ? cases.plain : cases.code.map(({ text }) => text)
const named = cases.code.find(({ name }) => name === params.get('name'))?.text
const chosen = own ?? named
const texts = chosen
  ? [chosen]
  : all.slice(Number(params.get('from') ?? 0), Number(params.get('to') ?? all.length))

export function Reply({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const withCodeFences = useCodeFences()

  return (
    <MessageResponse streaming={streaming} visualize selectInlineCode>
      {withCodeFences(text, streaming)}
    </MessageResponse>
  )
}

export function Writing({ text }: { text: string }) {
  const [end, setEnd] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => setEnd((now) => Math.min(now + 40, text.length)), 16)

    return () => clearInterval(timer)
  }, [text])

  return (
    <div data-done={end >= text.length}>
      <Reply text={text.slice(0, end)} streaming={end < text.length} />
    </div>
  )
}

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <div className="min-h-screen bg-appBg p-6 text-main">
    <main className="mx-auto flex max-w-3xl flex-col gap-5">
      {set === 'stream' ? (
        <Writing text={chosen ?? texts.join('\n\nE também:\n\n')} />
      ) : (
        texts.map((text, i) =>
          set === 'code' && !chosen && i % 2 === 1 ? (
            <Reply key={text} text={text} />
          ) : (
            <UserMessage
              key={text}
              message={{ id: String(i), role: 'user', parts: [{ type: 'text', text }] }}
            />
          ),
        )
      )}
    </main>
  </div>,
)
