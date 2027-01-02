import type { ResearchService } from '../../research/contract'

export type WatchInput = {
  botId: string
  documentIds: string[]
  statement: string
  url: string
  service: ResearchService
}

export type WatchApproval = {
  documentId: string
  revision: string
  version: number
  sequence: number
}

export type WatchEntry = {
  id: string
  revision: string
  url: string
  service: ResearchService
  label?: string
}

export type WatchProposal = Omit<WatchApproval, 'revision'> & {
  title: string
  offset: number
  original: string
  replacement: string
}

export type WatchView = WatchEntry & {
  status: 'ready' | 'checking' | 'blocked' | 'unavailable'
  last?: {
    status: 'observed' | 'unavailable'
    checkedAt: string
    calls: 0 | 1
    usageUnknown?: true
  }
  evidence?: { excerpt: string; checkedAt: string }
  proposals: WatchProposal[]
}

export type SourceWatchOperation =
  | { kind: 'sourceWatches' }
  | { kind: 'sourceWatch'; id: string }
  | { kind: 'createSourceWatch'; input: WatchInput }
  | { kind: 'checkSourceWatch'; id: string; revision: string }
  | { kind: 'approveSourceWatch'; id: string; approval: WatchApproval }
  | { kind: 'stopSourceWatch'; id: string }
