import { Check, Copy, RotateCcw, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { announce } from '../a11y/announce'

import type { ReactNode } from 'react'

/** Keep drafts in this reply. Copying only uses the values visible in the current arrangement. */
export function PlanningCard({
  type,
  title,
  children,
  summary,
  undo,
  reset,
}: {
  type: string
  title: string
  children: ReactNode
  summary: string
  undo?: () => void
  reset?: () => void
}) {
  const [copied, setCopied] = useState<string>()

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(undefined), 2000)

    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText([title, summary].join('\n\n'))
      setCopied(summary)
      announce(t('Copied'))
    } catch {
      toast.error(t('Copy failed'))
    }
  }

  return (
    <section
      aria-label={title}
      data-ui-block={type}
      className="@container my-2 min-w-0 rounded-[14px] border border-line-control bg-surface-sheet p-4 text-[13px] text-main"
    >
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 dir="auto" className="min-w-0 flex-1 basis-40 break-words text-[15px] font-semibold">
          {title}
        </h3>
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="ghost" size="xs" disabled={!reset && !undo} onClick={reset ?? undo}>
            {reset ? (
              <RotateCcw aria-hidden className="size-3.5" />
            ) : (
              <Undo2 aria-hidden className="size-3.5" />
            )}
            {reset ? t('Reset') : t('Undo')}
          </Button>
          <Button size="xs" variant="secondary" onClick={() => void copy()}>
            {copied === summary ? (
              <Check aria-hidden className="size-3.5 text-status-success" />
            ) : (
              <Copy aria-hidden className="size-3.5" />
            )}
            {copied === summary ? t('Copied') : t('Copy')}
          </Button>
        </div>
      </header>
      {children}
      <p className="mt-3 text-[12px] text-tertiary">
        {t('Draft only. Copy your changes before leaving the chat.')}
      </p>
    </section>
  )
}
