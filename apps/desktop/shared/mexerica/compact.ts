/** What `/compact` did to one AI session behind a chat (MEP-1981); see manual-compaction/outcome.ts on the server. */
export type CompactionResult =
  'compacted' | 'renewed' | 'confirm' | 'nothing' | 'busy' | 'offline' | 'failed' | 'unconfirmed'

export type CompactionAnswer = {
  /** `renewal` comes with `confirm`: the server's proof of what was asked, sent back as the yes. */
  results: { sessionId: string; title?: string; result: CompactionResult; renewal?: string }[]
}

export type CompactWindowApi = {
  /** `renew` holds the `renewal` of each session the person agreed to restart, which nothing undoes. */
  mexericaCompact(sessionId: string, teamId: string, renew?: string[]): Promise<CompactionAnswer>
}
