// Mexerica (MEP-2769): identity and presentation data that must still match at confirmation.
import type { MoveDestinationCheck } from './destination'
import type { movePlan } from './movePlan'
import type { MoveState } from './moveStore'

export function accessSnapshot(check: MoveDestinationCheck | null) {
  if (!check) return null

  return {
    computerDeviceId: check.computer?.deviceId ?? null,
    losingIds: check.losing.map(({ id }) => id).sort((a, b) => a.localeCompare(b)),
  }
}

export function movePreviewChanged(
  held: Extract<MoveState, { step: 'asking' }>,
  preview: ReturnType<typeof movePlan>,
  access: ReturnType<typeof accessSnapshot>,
) {
  return (
    JSON.stringify({
      plan: held.plan,
      lines: held.lines,
      docs: held.docs,
      services: held.services?.revision,
      withoutFiles: held.withoutFiles,
      access: held.access,
      projectChanges: held.projectChanges,
    }) !==
    JSON.stringify({
      plan: preview.plan,
      lines: preview.lines,
      docs: preview.docs,
      services: preview.services?.revision,
      withoutFiles: preview.withoutFiles,
      access,
      projectChanges: preview.projectChanges,
    })
  )
}
