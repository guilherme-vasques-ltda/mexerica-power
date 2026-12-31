import { CodeBlockContainer, CodeBlockCopyButton, CodeBlockHeader } from 'streamdown'

import type { ReactNode } from 'react'

/** A very long text as one piece, where a line and color at a time would freeze the window. */
export function PlainCodeBlock({
  code,
  language,
  control,
}: {
  code: string
  language: string
  control: ReactNode
}) {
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
          <code>{code}</code>
        </pre>
      </div>
    </CodeBlockContainer>
  )
}
