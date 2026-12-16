// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertCircle, CheckCircle2 } from 'lucide-react'

import { t } from '../../i18n'

import type { McpServerProbeResult } from '../../types/mcp-servers'
import type { ProbeFeedback } from './mcpServerProbe'

type OkProbeResult = Extract<McpServerProbeResult, { ok: true }>

function probeSummary(result: OkProbeResult): string {
  if (result.partial) {
    return result.tools.length > 0
      ? t('{shown}+ tools discovered', { shown: result.tools.length })
      : t('Partial tool list')
  }
  const count = result.toolCount ?? result.tools.length

  if (count === 0) return t('No tools returned')
  if (count === 1) return t('1 tool discovered')

  return t('{count} tools discovered', { count })
}

function probeFooterNote(result: OkProbeResult): string | null {
  if (result.partial) {
    return result.tools.length > 0
      ? t('Showing first {shown} tools (partial list)', { shown: result.tools.length })
      : null
  }
  if (
    result.truncated &&
    result.toolCount !== undefined &&
    result.tools.length < result.toolCount
  ) {
    return t('Showing first {shown} of {total} tools', {
      shown: result.tools.length,
      total: result.toolCount,
    })
  }

  return null
}

export function McpProbeFeedbackPanel({ feedback }: { feedback: ProbeFeedback }) {
  if (feedback.kind === 'error') {
    return (
      <div
        role="alert"
        className="rounded-lg border border-error/30 bg-error/10 px-3 py-2.5 text-[12.5px]"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="font-medium text-error">{t('Connection test failed')}</div>
            <p className="mt-0.5 break-words text-secondary">{feedback.message}</p>
          </div>
        </div>
      </div>
    )
  }

  const { result } = feedback

  if (!result.ok) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-error/30 bg-error/10 px-3 py-2.5 text-[12.5px]"
      >
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-error">{t('Connection test failed')}</span>
              <span className="text-[11.5px] text-tertiary">{String(result.latencyMs)} ms</span>
            </div>
            <p className="mt-0.5 break-words text-secondary">{result.error}</p>
          </div>
        </div>
      </div>
    )
  }

  const footerNote = probeFooterNote(result)

  return (
    <div
      role="status"
      className="rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-[12.5px]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {t('Connected')} · {probeSummary(result)}
          </span>
        </div>
        <span className="text-[11.5px] text-tertiary">{String(result.latencyMs)} ms</span>
      </div>
      {result.tools.length > 0 && (
        <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto border-t border-success/20 pt-2">
          {result.tools.map((tool) => (
            <li key={tool.name} className="text-[12px] leading-snug">
              <span className="font-mono font-medium text-main">{tool.name}</span>
              {tool.description && (
                <span className="ml-1.5 text-secondary">— {tool.description}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {footerNote && <p className="mt-1.5 text-[11.5px] text-tertiary">{footerNote}</p>}
    </div>
  )
}
