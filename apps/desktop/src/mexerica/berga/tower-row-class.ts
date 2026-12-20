import clsx from 'clsx'

/** Shared row styling for the tower list and its compact rail. */
export function rowClass(selected: boolean) {
  return clsx(
    'group flex min-h-9 w-full cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-left text-[13px] outline-none',
    'hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus',
    selected && 'bg-state-selected',
  )
}
