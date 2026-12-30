import { AppError } from '@/lib/errors'

// Only the desktop upgrade route uses this. The host's diagnostic can contain
// local paths or other private details. Send only a known code to the viewer.
const reasons = [
  'mac_sharing_stopped',
  'mac_screen_recording_required',
  'mac_pilot_screen_recording_required',
  'mac_accessibility_required',
]

export function desktopRefusal(error: unknown): string | undefined {
  if (
    !(error instanceof AppError) ||
    error.status !== 409 ||
    error.code !== 'agent_instance_failed'
  )
    return undefined

  return reasons.find((reason) => error.message.endsWith(` [${reason}]`))
}
