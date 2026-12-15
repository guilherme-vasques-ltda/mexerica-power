import { localDiagnostics } from '../local-diagnostics/service.ts'
import { onPageGone } from '../page-owner.ts'

import type { WebContents } from 'electron'

type DiagnosticPage = {
  controller: AbortController
  stop?: () => void
}

const pages = new Map<WebContents, { page: DiagnosticPage; dispose: () => void }>()

export function diagnosticPage(contents: WebContents): DiagnosticPage {
  const existing = pages.get(contents)

  if (existing) return existing.page
  const page: DiagnosticPage = { controller: new AbortController() }
  const dispose = () => {
    detach()
    page.controller.abort()
    page.stop?.()
    pages.delete(contents)
    localDiagnostics.pageGone(page)
  }
  const detach = onPageGone(contents, dispose)

  pages.set(contents, { page, dispose })

  return page
}

export function disposeDiagnosticPages() {
  for (const { dispose } of pages.values()) dispose()
}
