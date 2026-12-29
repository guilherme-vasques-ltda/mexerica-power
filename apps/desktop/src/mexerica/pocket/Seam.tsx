/** Where the bottom corners are cut, and how far the thread runs from the edge. */
const CUT = 22
const IN = 6
const HEM = 15
const SPAN = CUT - IN
const THREAD = {
  stroke: 'rgb(var(--color-line-brand))',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeDasharray: '5 5.5',
} as const
const cut = `calc(100% - ${String(CUT)}px)`
const SHAPE = `polygon(0 0, 100% 0, 100% ${cut}, ${cut} 100%, ${String(CUT)}px 100%, 0 ${cut})`

/** The pocket's cloth, its hem and the orange thread, drawn behind what it holds at any size. */
export function Seam() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <span
        className="absolute inset-0 rounded-t-lg bg-surface-muted"
        style={{ clipPath: SHAPE }}
      />
      <span
        className="absolute inset-x-0 top-0 rounded-t-lg bg-surface-muted"
        style={{ height: HEM }}
      />
      {(['left', 'right'] as const).map((edge) => (
        <span key={edge}>
          <span
            className="absolute w-0.5"
            style={{ top: HEM + 7, bottom: CUT + 2, [edge]: IN - 1 }}
          >
            <svg className="absolute size-full overflow-visible">
              <line x1="1" y1="0" x2="1" y2="100%" {...THREAD} />
            </svg>
          </span>
          <svg
            className="absolute overflow-visible"
            style={{ width: SPAN, height: SPAN, bottom: IN, [edge]: IN }}
          >
            <path d={edge === 'left' ? 'M1 1l14 14' : 'M15 1l-14 14'} {...THREAD} />
          </svg>
          <svg className="absolute h-2 w-2" style={{ [edge]: 10, top: HEM / 2 - 4 }}>
            <path d="M1 1.8h6M1 6.2h6" {...THREAD} strokeDasharray={undefined} />
          </svg>
        </span>
      ))}
      <span className="absolute h-0.5" style={{ left: CUT + 4, right: CUT + 4, bottom: IN - 1 }}>
        <svg className="absolute size-full overflow-visible">
          <line x1="0" y1="1" x2="100%" y2="1" {...THREAD} />
        </svg>
      </span>
    </span>
  )
}
