import { queryKeys } from '../../lib/query/keys.ts'
import { objectOf, payloadOf } from '../chat/tool-payload.ts'

import { readPreviewFile } from './reference.ts'

import type { PageVersion } from './contract'
import type { PageOrigin } from '../../../shared/mexerica/pages'

type Receipt = { version: number; fileId: string }
export type ProposalPair = readonly [Receipt, Receipt]
export type ProposalOrigin = PageOrigin & { title: string }

function receipt(value: Record<string, unknown> | undefined) {
  const { fileId, version } = value ?? {}

  return typeof fileId === 'string' &&
    fileId &&
    typeof version === 'number' &&
    Number.isSafeInteger(version) &&
    version > 0
    ? { fileId, version }
    : null
}

/** Only the explicit pair in the tool receipt is accepted. */
export function proposalPair(output: unknown): ProposalPair | null {
  const drive = objectOf(payloadOf(output)?.drive)
  const a = receipt(objectOf(drive?.proposal))
  const b = receipt(drive)

  return a && b && a.version < b.version && a.fileId !== b.fileId ? [a, b] : null
}

export function matchingProposals(versions: PageVersion[], pair: ProposalPair) {
  const match = ({ version, fileId }: Receipt) =>
    versions.find((item) => item.canComment && item.version === version && item.fileId === fileId)
  const a = match(pair[0])
  const b = match(pair[1])

  return a && b ? ([a, b] as const) : null
}

export async function availableProposals(origin: PageOrigin, pair: ProposalPair) {
  const { teamId, botId, artifactId } = origin
  const versions = await window.api.mexericaBotStorage(teamId, botId, {
    kind: 'pageVersions',
    artifactId,
  })

  return matchingProposals(versions, pair)
}

export function proposalsQuery(origin: ProposalOrigin, userId: string, pair: ProposalPair) {
  const { teamId, botId, artifactId } = origin

  return {
    queryKey: queryKeys.pageProposals(
      teamId,
      userId,
      botId,
      artifactId,
      pair[0].fileId,
      pair[1].fileId,
    ),
    gcTime: 0,
    queryFn: async () => {
      const versions = await availableProposals(origin, pair)

      if (!versions) return null

      return Promise.all(
        pair.map((choice, index) =>
          readPreviewFile({ ...origin, ...versions[index]!, fileId: choice.fileId }),
        ),
      )
    },
  }
}
