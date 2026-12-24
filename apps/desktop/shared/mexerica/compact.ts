/** What `/compact` did to one AI session behind a chat (MEP-1981); see manual-compaction/outcome.ts on the server. */
export type CompactionResult =
  'compacted' | 'renewed' | 'nothing' | 'busy' | 'offline' | 'failed' | 'unconfirmed'

export type CompactionAnswer = {
  results: { sessionId: string; title?: string; result: CompactionResult }[]
}

export type CompactWindowApi = {
  mexericaCompact(sessionId: string, teamId: string): Promise<CompactionAnswer>
}
