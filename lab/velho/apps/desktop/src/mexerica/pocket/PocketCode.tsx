import { namedFacts } from './data-names'
import { PocketFacts } from './PocketFacts'

const isFlat = (value: unknown): value is Record<string, string | number | boolean> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((field) => ['string', 'number', 'boolean'].includes(typeof field))

/**
 * The exact text of a command or of what a tool receives, whole, on the pocket's own cloth. An
 * input with plain fields reads as a name and its value.
 */
export function PocketCode({
  label,
  value,
  command = false,
  raw = false,
}: {
  label: string
  value: unknown
  /** A command always runs left to right, whatever letters are in it. */
  command?: boolean
  /** With the names its fields have in the call itself. */
  raw?: boolean
}) {
  const words = !raw && isFlat(value)

  return (
    <div>
      <div className="mb-0.5 text-[12px] text-secondary">{label}</div>
      <div
        role="group"
        tabIndex={0}
        aria-label={label}
        className={`selectable max-h-72 overflow-auto whitespace-pre-wrap rounded text-main outline-none scrollbar-thin [overflow-wrap:anywhere] focus-visible:ring-1 focus-visible:ring-line-focus ${words ? 'text-[13.5px] leading-[1.5]' : 'font-mono text-[13px] leading-[1.55]'}`}
      >
        {isFlat(value) ? (
          <PocketFacts
            facts={
              raw
                ? Object.entries(value).map(([name, field]) => [name, String(field)] as const)
                : namedFacts(value)
            }
          />
        ) : (
          // Read in its own direction, so a path or a flag is never turned around.
          <div dir={command ? 'ltr' : 'auto'}>
            {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
          </div>
        )}
      </div>
    </div>
  )
}
