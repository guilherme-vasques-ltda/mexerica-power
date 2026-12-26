import { botStoragePath, safeId } from '../files/contract.ts'

/** One version of an interactive page a Bot made, kept in the Bot's Drive (MEP-2206). */
export type PageVersion = { version: number; sha256: string; fileId?: string; canComment?: boolean }

export function parsePageVersions(raw: unknown): PageVersion[] {
  const versions = (raw as { versions?: unknown } | null)?.versions

  if (!Array.isArray(versions)) return []

  return versions.flatMap((item: unknown) => {
    const { version, sha256, fileId, canComment } = (item ?? {}) as Record<string, unknown>

    return typeof version === 'number' && typeof sha256 === 'string'
      ? [
          {
            version,
            sha256,
            ...(typeof fileId === 'string' && fileId
              ? { fileId, canComment: canComment === true }
              : {}),
          },
        ]
      : []
  })
}

/** The link the server signs to show one version of a page in a browser. */
export function pageLinkPath(
  sessionId: string,
  teamId: string | undefined,
  artifactId: string,
  version: number,
) {
  const page = encodeURIComponent(safeId(artifactId))
  const number = encodeURIComponent(String(version))

  return botStoragePath(sessionId, `prototypes/${page}/versions/${number}/link`, { teamId })
}
