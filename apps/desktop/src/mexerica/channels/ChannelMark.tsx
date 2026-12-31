import clsx from 'clsx'

/** A channel's #, with the brand's leaf at its tip. */
export function ChannelMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      aria-hidden
      className={clsx('shrink-0', className)}
    >
      <path d="M3.5 10h15M2.5 15.5h15M8.5 5 6.2 21M15.2 7.2 13.2 21" />
      <path
        d="M15.5 7c-.3-3.4 1.9-5.3 6-5.3.2 3.7-2 5.7-6 5.3Z"
        className="fill-success"
        stroke="none"
      />
    </svg>
  )
}

/** The # where a list draws a face, in the same box, so the names stay in line. */
export function ChannelRowMark({ size = 36 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center text-secondary"
      style={{ width: size, height: size }}
    >
      <ChannelMark size={Math.round(size * 0.64)} />
    </span>
  )
}
