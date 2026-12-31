// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../../i18n'
import { computerActionText } from '../../mexerica/chat/approval-copy'
import { Button } from '../ui/button'

import type { NativeCuaApprovalSummary } from '../../api/agent-chat-types'

export function NativeApprovalDetails({
  summary,
  loading,
  onRetry,
}: {
  summary?: NativeCuaApprovalSummary
  loading?: boolean
  onRetry?: () => void
}) {
  return (
    <div className="space-y-1 break-words text-[13px] text-main">
      {summary ? (
        <>
          <div>{computerActionText(summary.tool)}</div>
          {summary.pid && <div>{t('Target PID {pid}', { pid: summary.pid })}</div>}
          {summary.frontmost && <div>{t('Target is the foreground application')}</div>}
          {summary.origin && <div>{t('Origin {origin}', { origin: summary.origin })}</div>}
          {summary.characters !== undefined && (
            <div>{t('Text length {count} characters', { count: summary.characters })}</div>
          )}
          {summary.key && (
            <div>
              {t('Keyboard shortcut {shortcut}', {
                shortcut: [...(summary.modifiers ?? []), summary.key].join(' + '),
              })}
            </div>
          )}
        </>
      ) : loading ? (
        t('Loading…')
      ) : (
        <>
          <div>{t('Could not load approval details')}</div>
          {onRetry && (
            <Button type="button" size="sm" variant="ghost" onClick={onRetry}>
              {t('Try again')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
