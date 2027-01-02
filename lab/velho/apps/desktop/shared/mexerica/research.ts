/** What the app may ask of research (MEP-1598): the same shape main accepts in `electron/mexerica/research.ts`. */
export type MonitoredSourceConfig = { url: string; refreshHours: number; validHours: number }

export type CorrectionRequest = {
  teamId: string
  botId: string
  attempt: string
  document: { id: string; version: number; sequence: number }
  claim: string
  sourceUrl: string
  service: 'exa' | 'firecrawl'
  correction?: string
}

export type ResearchOp =
  | { kind: 'correction'; request: CorrectionRequest }
  | { kind: 'offer' }
  | { kind: 'state' }
  | { kind: 'source' | 'checkSource'; botId: string }
  | {
      kind: 'saveSource'
      botId: string
      revision: string | null
      source: MonitoredSourceConfig | null
    }
  | { kind: 'active'; service: string | null }
  | { kind: 'saveKey'; service: string; key: string }
  | { kind: 'testKey' | 'removeKey'; service: string }
  | { kind: 'bot'; botId: string; services: Record<string, boolean> }
