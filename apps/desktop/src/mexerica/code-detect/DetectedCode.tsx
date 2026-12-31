import { useCallback, useContext, useMemo, useState } from 'react'
import {
  CodeBlock,
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockHeader,
  StreamdownContext,
} from 'streamdown'

import { formatCode } from '../../../../../packages/code-detect/src/detect.ts'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useActivityFindActive } from '../activity-detail/find'

import { DETECTED_CODE_ATTR, keepSource } from './findText'
import { PREFIX } from './languages'

const FOLDED_LINES = 10
const FOLDED_CHARS = 900
const COLORED_CHARS = 60_000

/** A very long text as one piece, where a line and color at a time would freeze the window. */
function PlainCodeBlock({ code, language }: { code: string; language: string }) {
  return (
    <CodeBlockContainer language={language}>
      <CodeBlockHeader language={language} />
      <div className="absolute end-0">
        <div data-streamdown="code-block-actions">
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

/** The first lines of a long block, or undefined when it is short enough to show whole. */
function firstLines(code: string): string | undefined {
  let end = -1

  for (let i = 0; i < FOLDED_LINES; i++) {
    end = code.indexOf('\n', end + 1)
    if (end < 0) break
  }
  // Two more lines cost less room than the button.
  const long = end >= 0 && code.slice(end + 1).split('\n', 3).length > 2

  if (!long && code.length <= FOLDED_CHARS * 1.5) return undefined

  return code.slice(0, Math.min(end < 0 ? code.length : end, FOLDED_CHARS))
}

/** A block found by `useCodeFences`, drawn with the chat's own code block. */
export function DetectedCode({ code: fenced, language }: { code: string; language: string }) {
  // Markdown ends a fence's text with a line break the message does not have.
  const code = fenced.replace(/\n$/, '')
  const name = language.slice(PREFIX.length)
  const shown = useMemo(() => formatCode(name, code), [name, code])
  const start = useMemo(() => firstLines(shown), [shown])
  const [open, setOpen] = useState(false)
  // The find bar searches what is on screen, so nothing stays folded while it is in use.
  const finding = useActivityFindActive()
  const folded = start !== undefined && !open && !finding
  const context = useContext(StreamdownContext)
  const layout = useMemo(() => ({ ...context, codeBlockMaxHeight: '70vh' }), [context])
  const ref = useCallback((element: HTMLElement | null) => keepSource(element, code), [code])

  return (
    <div ref={ref} {...{ [DETECTED_CODE_ATTR]: folded ? 'folded' : '' }}>
      {shown.length > COLORED_CHARS && !folded ? (
        <PlainCodeBlock code={shown} language={name} />
      ) : (
        <StreamdownContext.Provider value={layout}>
          <CodeBlock code={folded ? start : shown} language={name} lineNumbers={false}>
            <CodeBlockCopyButton code={shown} />
          </CodeBlock>
        </StreamdownContext.Provider>
      )}
      {start !== undefined && !finding && (
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? t('Show less') : t('Show all')}
        </Button>
      )}
    </div>
  )
}
