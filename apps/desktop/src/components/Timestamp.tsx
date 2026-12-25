import { relativeTimeFromNow } from './agent/panel/textUtils'

/** A moment as relative time, with the exact date on hover. */
export function Timestamp({ value }: { value: string }) {
  const date = new Date(value)

  return (
    <time
      dateTime={value}
      title={Number.isNaN(date.getTime()) ? undefined : date.toLocaleString()}
      className="text-tertiary"
    >
      {relativeTimeFromNow(value)}
    </time>
  )
}
