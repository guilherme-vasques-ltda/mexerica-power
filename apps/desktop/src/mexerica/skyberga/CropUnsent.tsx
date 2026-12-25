import { sky } from './copy.ts'

/** `kept`: the box still holds the very question that went with the crop. */
export function CropUnsent({ kept }: { kept: boolean }) {
  return (
    <p
      role="alert"
      className="rounded-xl border border-status-warning/40 bg-status-warning/10 px-3 py-2 font-sans text-[12px] font-semibold text-status-warning"
    >
      {sky(
        kept
          ? 'The crop was not sent. Your question is in the box below.'
          : 'The crop was not sent.',
      )}
    </p>
  )
}
