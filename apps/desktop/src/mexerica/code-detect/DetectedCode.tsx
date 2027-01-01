import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CodeBlock, CodeBlockCopyButton, StreamdownContext } from 'streamdown'

import { formatCode } from '../../../../../packages/code-detect/src/detect.ts'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { useActivityFindActive } from '../activity-detail/find'
import { COLORED_CHARS } from '../code-views/limits'
import { useFenceCode } from '../code-views/longFences'
import { PlainCodeBlock } from '../code-views/PlainCodeBlock'
import { WITH_CONTROL, useCodeView } from '../code-views/useCodeView'

import { DETECTED_CODE_ATTR, keepSource } from './findText'
import { PREFIX } from './languages'

const FOLDED_LINES = 10
const FOLDED_CHARS = 900

/** A line that wraps goes on under its own indentation, not at the margin. */
function hangLines(element: HTMLElement) {
  for (const line of element.querySelectorAll<HTMLElement>('code > span')) {
    const indent = /^ */.exec(line.textContent ?? '')?.[0].length ?? 0

    line.style.paddingInlineStart = `${String(indent)}ch`
    line.style.textIndent = `-${String(indent)}ch`
  }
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
export function DetectedCode({
  code: fenced,
  language,
  meta: after = '',
}: {
  code: string
  language: string
  meta?: string
}) {
  // Markdown ends a fence's text with a line break the message does not have.
  const code = useFenceCode(fenced).replace(/\n$/, '')
  const name = language.slice(PREFIX.length)
  const shown = useMemo(() => formatCode(name, code), [name, code])
  const start = useMemo(() => firstLines(shown), [shown])
  const [open, setOpen] = useState(false)
  // The find bar searches what is on screen, so nothing stays folded while it is in use.
  const finding = useActivityFindActive()
  const { control, preview } = useCodeView({ language: name, code, copied: shown })
  const folded = start !== undefined && !open && !finding
  const context = useContext(StreamdownContext)
  const layout = useMemo(() => ({ ...context, codeBlockMaxHeight: '70vh' }), [context])
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = ref.current

    if (!element) return
    keepSource(element, { source: code, after })
    hangLines(element)
    // The colored lines arrive after the first drawing.
    const observer = new MutationObserver(() => hangLines(element))

    observer.observe(element, { childList: true, subtree: true })

    return () => observer.disconnect()
  }, [code, after])

  return (
    <div
      ref={ref}
      className={control ? WITH_CONTROL : undefined}
      {...{ [DETECTED_CODE_ATTR]: folded ? 'folded' : '' }}
    >
      {preview ??
        (shown.length > COLORED_CHARS && !folded ? (
          <PlainCodeBlock code={shown} language={name} control={control} />
        ) : (
          <StreamdownContext.Provider value={layout}>
            <CodeBlock code={folded ? start : shown} language={name} lineNumbers={false}>
              {control}
              <CodeBlockCopyButton code={shown} />
            </CodeBlock>
          </StreamdownContext.Provider>
        ))}
      {start !== undefined && !finding && !preview && (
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
