import { useContext, useEffect, useMemo, useState } from 'react'
import { CodeBlockContainer, CodeBlockCopyButton, CodeBlockHeader } from 'streamdown'

import { RangeSwitch } from '../../components/ui/range-switch'
import { t } from '../../i18n'
import { useActivityFindActive } from '../activity-detail/find'

import { CodePreview } from './CodePreview'
import { MarkdownContext } from './markdownContext'
import { codeView } from './views'

import type { CodeView } from './views'
import type { ReactNode } from 'react'

type Shown = 'code' | 'preview'

/** Room for the language, the switch and the copy button side by side, even around a short code. */
export const WITH_CONTROL = 'min-w-72'

const KEPT = 100
// A message leaves the screen and comes back; the block keeps what was chosen for it.
const chosen = new Set<string>()

function remember(key: string, shown: Shown) {
  chosen.delete(key)
  if (shown === 'code') return
  if (chosen.size >= KEPT) chosen.delete(chosen.values().next().value ?? '')
  chosen.add(key)
}

/**
 * The switch between a block's code and what it stands for, and the block drawn as the second.
 * Both are empty when the code is all there is to see. `copied` is what the copy button takes.
 */
export function useCodeView({
  language,
  code,
  ready = true,
  copied = code,
}: {
  language: string
  code: string
  ready?: boolean
  copied?: string
}): { control: ReactNode; preview: ReactNode } {
  const Markdown = useContext(MarkdownContext)
  const found = useMemo(() => (ready ? codeView(language, code) : null), [ready, language, code])
  const [late, setLate] = useState<{ from: unknown; view: CodeView | null }>()
  const key = `${language}\n${code}`
  const [shown, setShown] = useState<Shown>(() => (chosen.has(key) ? 'preview' : 'code'))
  // The find bar looks for the words of the message, which the code has.
  const finding = useActivityFindActive()

  useEffect(() => {
    if (!(found instanceof Promise)) return
    let here = true

    void found.then((view) => here && setLate({ from: found, view }))

    return () => {
      here = false
    }
  }, [found])
  const view = found instanceof Promise ? (late?.from === found ? late.view : null) : found

  if (!view || !Markdown) return { control: null, preview: null }
  const show = (next: Shown) => {
    remember(key, next)
    setShown(next)
  }
  const control = (
    <RangeSwitch
      label={t('View')}
      options={[
        { value: 'code', label: t('Code') },
        { value: 'preview', label: t('Visualize') },
      ]}
      value={finding ? 'code' : shown}
      onChange={show}
    />
  )

  if (shown === 'code' || finding) return { control, preview: null }

  return {
    control,
    preview: (
      <CodeBlockContainer
        language={language}
        className={view.kind === 'page' ? 'w-[640px] max-w-full' : undefined}
      >
        <CodeBlockHeader language={language} />
        <div className="absolute end-0">
          <div data-streamdown="code-block-actions" className="flex items-center gap-2">
            {control}
            <CodeBlockCopyButton code={copied} />
          </div>
        </div>
        <div className="max-h-[70vh] overflow-auto px-3 py-2.5 text-[13.5px] scrollbar-thin">
          <CodePreview view={view} code={code} Markdown={Markdown} onStuck={() => show('code')} />
        </div>
      </CodeBlockContainer>
    ),
  }
}
