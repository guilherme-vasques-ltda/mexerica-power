/** The leaf on an icon, flat. */
export const Leaf = ({ className }: { className?: string }) => (
  <svg aria-hidden width="12" height="12" viewBox="0 0 12 12" className={className}>
    <path d="M1.5 10.5C1 5 4 1.5 10.5 1.5 10.5 8 7 11 1.5 10.5Z" fill="#6FA84A" />
  </svg>
)

/** Two segments of the fruit: something waits, and nothing moves. */
export const Segments = () => (
  <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" className="flex-none">
    <circle
      cx="12"
      cy="12"
      r="10"
      fill="none"
      stroke="rgb(var(--color-line-control))"
      strokeWidth="2.5"
    />
    <path d="M12 12 12 3.5A8.5 8.5 0 0 1 19.4 7.8Z" fill="rgb(var(--color-line-brand))" />
    <path
      d="M12 12 19.9 9A8.5 8.5 0 0 1 19.4 16.3Z"
      fill="rgb(var(--color-line-brand))"
      opacity=".55"
    />
  </svg>
)
