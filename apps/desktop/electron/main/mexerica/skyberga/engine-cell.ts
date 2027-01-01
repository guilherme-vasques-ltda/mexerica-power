// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A cell of LibreOffice takes a value written to it and ignores it. The engine that reads the window
// knows the way: it goes to the cell by its address, types and commits it, and reads it back.
import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'

const CALC = 'org.libreoffice.script'
const ADDRESS = /^[a-z]{1,3}[1-9]\d{0,6}$/iu

/** The engine call that writes this cell, or null for any other control. */
export function cellCall(
  intent: ActionIntent,
  bundleId: string | null | undefined,
  args: Record<string, unknown>,
) {
  if (intent.action !== 'type_text' || bundleId !== CALC) return null
  const { role, redactedLabel } = intent.target.semantic

  if (role !== 'AXTextField' || !ADDRESS.test(redactedLabel) || /[\n\r\t]/u.test(intent.args.text))
    return null
  // The tool refuses a call with anything it does not know.
  const { session, pid, window_id, element_token } = args

  return {
    tool: 'set_value' as const,
    args: { session, pid, window_id, element_token, value: intent.args.text },
  }
}
