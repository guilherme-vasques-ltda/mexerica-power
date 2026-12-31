import { useMemo } from 'react'
import { CodeBlockContainer, CodeBlockCopyButton, CodeBlockHeader } from 'streamdown'

import type { ReactNode } from 'react'

const PART_LINES = 100
const LINE_EM = 1.55

/** The text in parts of whole lines. */
function partsOf(code: string): string[] {
  const parts: string[] = []
  let from = 0

  while (from < code.length) {
    let end = from

    for (let i = 0; i < PART_LINES && end >= 0; i++) end = code.indexOf('\n', end) + 1 || -1
    if (end < 0) end = code.length
    parts.push(code.slice(from, end))
    from = end
  }

  return parts
}

/** A very long text without color, whose parts are laid out only as they come on screen. */
export function PlainCodeBlock({
  code,
  language,
  control,
}: {
  code: string
  language: string
  control: ReactNode
}) {
  const parts = useMemo(() => partsOf(code), [code])

  return (
    <CodeBlockContainer language={language}>
      <CodeBlockHeader language={language} />
      <div className="absolute end-0">
        <div data-streamdown="code-block-actions" className="flex items-center gap-2">
          {control}
          <CodeBlockCopyButton code={code} />
        </div>
      </div>
      <div data-streamdown="code-block-body" className="max-h-[70vh] overflow-auto">
        <pre>
          <code>
            {parts.map((part, i) => (
              <div
                key={i}
                style={{
                  contentVisibility: 'auto',
                  containIntrinsicSize: `auto ${String(PART_LINES * LINE_EM)}em`,
                }}
              >
                {part}
              </div>
            ))}
          </code>
        </pre>
      </div>
    </CodeBlockContainer>
  )
}
