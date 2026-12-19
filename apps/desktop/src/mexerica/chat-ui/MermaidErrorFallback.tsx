import { AlertTriangle } from 'lucide-react'

import { t } from '../../i18n'

import './mermaid.css'

import type { MermaidErrorComponentProps } from 'streamdown'

/** Friendly fallback when Mermaid syntax fails: short notice + raw source, never a stack trace. */
export function MermaidErrorFallback({ chart }: MermaidErrorComponentProps) {
  return (
    <div
      role="alert"
      className="my-2 overflow-hidden rounded-md border border-line-control bg-surface-sunken/50 text-[13px]"
    >
      <div className="flex items-center gap-1.5 border-b border-line-control/60 px-3 py-1.5 text-[12px] font-medium text-warning">
        <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
        <span>{t('Could not render diagram')}</span>
      </div>
      <pre className="m-0 overflow-x-auto px-3 py-2.5 font-mono text-[12.5px] leading-[1.55] text-main">
        <code>{chart}</code>
      </pre>
    </div>
  )
}
