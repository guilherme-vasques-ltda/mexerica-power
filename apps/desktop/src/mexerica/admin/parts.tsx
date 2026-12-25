import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { LoadFailed, SubHeader } from '../../views/settings/shared'

import { adminNumber, adminText } from './text'

import type { ReactNode } from 'react'

/** A labelled figure; numbers are formatted in the app's language unless already text. */
export function Stat({
  label,
  value,
  hint,
}: {
  label: string
  value: number | string
  hint?: string
}) {
  return (
    <div className="rounded-lg border border-main px-3 py-2.5">
      <div className="text-[12px] text-tertiary">{label}</div>
      <div className="mt-0.5 text-[18px] font-semibold tabular-nums text-main">
        {typeof value === 'number' ? adminNumber(value) : value}
      </div>
      {hint && <div className="mt-0.5 text-[11.5px] text-tertiary">{hint}</div>}
    </div>
  )
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{children}</div>
}

export function Block({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <section className="mb-8">
      <SubHeader title={title} />
      {hint && <p className="-mt-2 mb-3 text-[12px] text-tertiary">{hint}</p>}
      {children}
    </section>
  )
}

/** A read that failed: the server's 404 means it has no such figures yet, not a fault. */
export function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (parseAtlasError(error).code === 'not_found') {
    return <p className="text-[12.5px] text-tertiary">{adminText('notOnServer')}</p>
  }

  return <LoadFailed message={adminText('loadFailed')} onRetry={onRetry} />
}

export function Loading() {
  return <div className="h-20 animate-pulse rounded-lg bg-[var(--sidebar-overlay-hover)]" />
}

type Query<T> = { data?: T; error: unknown; isError: boolean; refetch: () => unknown }

/** The figure once it loaded, the failure, or a placeholder while it loads. */
export function Loaded<T>({
  query,
  children,
}: {
  query: Query<T>
  children: (data: T) => ReactNode
}) {
  if (query.isError) return <Failed error={query.error} onRetry={() => void query.refetch()} />
  if (query.data === undefined) return <Loading />

  return <>{children(query.data)}</>
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-main">
      <table className="w-full text-left text-[12.5px]">
        <thead className="text-tertiary">
          <tr>
            {head.map((cell) => (
              <th key={cell} className="px-3 py-2 font-medium">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-main">
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-main">
              {row.map((cell, column) => (
                <td key={column} className="px-3 py-2 tabular-nums">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Reads the next page of a paged list, while there is one. */
export function LoadMore({
  query,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  if (!query.hasNextPage) return null

  return (
    <div className="mt-3">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      >
        {adminText('loadMore')}
      </Button>
    </div>
  )
}
