import { t } from '../../i18n'
import { isWithheldInput } from '../../mexerica/chat/approval-copy'
import { ToolRiskNotice } from '../../mexerica/outside-signals/ToolRiskNotice'
import { CodeSection } from '../agent/panel/CommandTerminalView'

import type { ToolRisk } from '../../mexerica/outside-signals/tool-risk'

/** What a tool approval asks about: why the agent runs the call, and what it was given, in full as the Task panel shows it. */
export function ToolApprovalDetails({
  description,
  input,
  risk,
}: {
  description?: string
  input?: unknown
  risk?: ToolRisk
}) {
  const shown = isWithheldInput(input) ? undefined : input

  if (!description && shown === undefined && !risk) return null

  return (
    <div className="mt-2 flex flex-col gap-2">
      {description && <p className="break-words text-[13px] text-secondary">{description}</p>}
      <ToolRiskNotice risk={risk} />
      {shown !== undefined && <CodeSection label={t('Input')} value={shown} />}
    </div>
  )
}
