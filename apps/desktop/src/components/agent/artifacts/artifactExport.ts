// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A download of an artifact that works anywhere, offline and forever: one file,
// named after its title. Nuphos hosts nothing; the user decides where it goes.
// The file itself is built in packages/page-export, shared with the server.
import { assemblePage } from '../../../../../../packages/page-export/src/assemble.ts'
import { t } from '../../../i18n/index.ts'

import { artifactFileName, artifactMimeType } from './artifactPayload.ts'

import type { FetchAsset } from '../../../../../../packages/page-export/src/assemble.ts'
import type { ArtifactVersion } from './artifactPayload.ts'

export { EXPORT_POLICY } from '../../../../../../packages/page-export/src/assemble.ts'

export type { FetchAsset } from '../../../../../../packages/page-export/src/assemble.ts'

export type ArtifactExport = {
  fileName: string
  mimeType: string
  content: string
  /** Remote files the page loads that could not be inlined. */
  missing: string[]
}

const MAX_ASSET_BYTES = 10 * 1024 * 1024

/** The renderer's fetch: no cookies, no referrer. Most CDNs allow the read. */
export const fetchAsset: FetchAsset = async (url) => {
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15_000),
    })

    if (!response.ok) return null
    const bytes = new Uint8Array(await response.arrayBuffer())

    if (bytes.byteLength > MAX_ASSET_BYTES) return null

    return { contentType: response.headers.get('content-type') ?? '', bytes }
  } catch {
    return null
  }
}

export async function exportArtifact(
  version: ArtifactVersion,
  fetcher: FetchAsset = fetchAsset,
): Promise<ArtifactExport> {
  const file = { fileName: artifactFileName(version), mimeType: artifactMimeType(version.kind) }

  if (version.kind === 'markdown' || version.kind === 'code' || version.kind === 'chart') {
    return { ...file, content: version.content, missing: [] }
  }

  return {
    ...file,
    ...(await assemblePage({ ...version, kind: version.kind }, fetcher, {
      liveData: t('live data the page loads from the web'),
      remoteModule: t('a module script that imports from the web'),
      importsMore: (url) => t('{url} (imports more modules from the web)', { url }),
    })),
  }
}
