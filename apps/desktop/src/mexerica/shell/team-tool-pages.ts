import { useEffect, useState } from 'react'

import type { ScopeSectionRenderer } from '../../app/scopeContent/context'

let loaded: ScopeSectionRenderer | undefined

/** Loads the team tool pages (Catalog among them), also ahead of the click that opens one. */
export async function loadTeamToolPages() {
  loaded ??= (await import('../../app/scopeContent/teamToolPages')).renderTeamToolPages

  return loaded
}

/**
 * The team tool pages once loaded. Not `lazy`: React holds a page back for 0.3 s once a Suspense
 * fallback has shown, and these are the pages opened most. Loaded, they show in the click's frame.
 */
export function useTeamToolPages() {
  const [pages, setPages] = useState<{
    render?: ScopeSectionRenderer
    failed?: { error: unknown }
  }>(() => ({ render: loaded }))

  useEffect(() => {
    if (pages.render) return
    loadTeamToolPages().then(
      (render) => setPages({ render }),
      (error: unknown) => setPages({ failed: { error } }),
    )
  }, [pages])
  if (pages.failed) throw pages.failed.error

  return pages.render
}
