import { isConfirmationReference, isWorkflowId, WORKFLOW_LIMITS } from './model.ts'

export type ConfirmationFieldsValue = {
  triggerId: string
  event: string
  timeout: string
  instruction: string
}

/** What the fields say for the new workflow, and whether it may be created with it. */
export function confirmationSettingsOf(
  value: ConfirmationFieldsValue,
  defaultTimeout: number | undefined,
  follow: boolean | undefined,
) {
  if (defaultTimeout === undefined) return { settings: undefined, valid: true }
  const instruction = follow ? value.instruction.trim() : ''
  const settings = {
    triggerId: value.triggerId.trim(),
    event: value.event.trim(),
    timeoutMinutes: value.timeout === '' ? defaultTimeout : Number(value.timeout),
    ...(instruction ? { instruction } : {}),
  }
  const valid =
    isWorkflowId(settings.triggerId) &&
    isConfirmationReference(settings.event) &&
    Number.isInteger(settings.timeoutMinutes) &&
    settings.timeoutMinutes >= 1 &&
    settings.timeoutMinutes <= WORKFLOW_LIMITS.timeoutMinutes

  return { settings, valid }
}
