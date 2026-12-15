import { PhoneCall } from 'lucide-react'
import { voiceSuspensionText } from './voice-mark'

import type { VoiceSuspension } from './voice-mark'

/** Above the composer: why the switch has no effect, and how it comes back when the server says. */
export function VoiceSuspendedNotice({ suspension }: { suspension: VoiceSuspension | undefined }) {
  if (!suspension) return null

  return (
    <div
      role="status"
      className="mx-3 mb-1.5 flex items-start gap-1.5 rounded-md bg-surface-muted px-2.5 py-1.5 text-[12px] text-secondary"
    >
      <PhoneCall className="mt-[2px] size-3.5 shrink-0" strokeWidth={1.8} aria-hidden />
      <span className="min-w-0">{voiceSuspensionText(suspension)}</span>
    </div>
  )
}
