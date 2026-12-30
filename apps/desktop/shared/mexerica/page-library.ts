import { safeId } from '../../src/mexerica/files/contract.ts'

import type { PageOrigin } from './pages'

export type PrivatePage = PageOrigin & {
  agentName: string
  title: string
  version: number
  fileId: string
  sha256: string
  createdAt: string
  canComment: boolean
}

export type PrivatePageList = { pages: PrivatePage[]; next?: string }

export function parsePrivatePages(raw: unknown, teamId: string): PrivatePageList {
  const answer = raw as { pages?: unknown; next?: unknown } | null

  if (!Array.isArray(answer?.pages)) throw new Error('Invalid answer')

  const pages = answer.pages.flatMap((value: unknown) => {
    const page = value as Partial<PrivatePage> | null

    if (!page || page.teamId !== teamId) return []
    const { agentName, title, version, botId, artifactId, fileId, sha256, createdAt } = page

    if (
      typeof agentName !== 'string' ||
      typeof title !== 'string' ||
      typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      typeof sha256 !== 'string' ||
      typeof createdAt !== 'string'
    )
      throw new Error('Invalid page')

    return [
      {
        teamId,
        botId: safeId(botId),
        artifactId: safeId(artifactId),
        agentName,
        title,
        version,
        fileId: safeId(fileId),
        sha256,
        createdAt,
        canComment: page.canComment === true,
      },
    ]
  })

  return { pages, ...(typeof answer.next === 'string' && { next: answer.next }) }
}
