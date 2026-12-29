import { t } from '../../i18n'
import { ToolRiskNotice } from '../../mexerica/outside-signals/ToolRiskNotice'
import { CodeSection } from '../agent/panel/CommandTerminalView'

import type { ToolRisk } from '../../mexerica/outside-signals/tool-risk'

/** What a tool approval asks about: why the agent runs the call, and what it was given, in full as the Task panel shows it. */
export function ToolApprovalDetails({
  description,
  input,
  command = false,
  risk,
}: {
  description?: string
  input?: unknown
  /** The input is the exact command. */
  command?: boolean
  risk?: ToolRisk
}) {
  if (!description && input === undefined && !risk) return null

  return (
    <div className="mt-2 flex flex-col gap-2">
      {description && <p className="break-words text-[13px] text-secondary">{description}</p>}
      <ToolRiskNotice risk={risk} />
      {input !== undefined && (
        <CodeSection label={command ? t('Command|noun') : t('Input')} value={input} />
      )}
    </div>
  )
}
