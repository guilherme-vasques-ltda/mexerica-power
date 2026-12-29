import type { CorrectionRequest } from './correction-contract'

/** What the app may ask of research (MEP-1598): the same shape main accepts in `electron/mexerica/research.ts`. */
export type ResearchOp =
  | { kind: 'correction'; request: CorrectionRequest }
  | { kind: 'offer' }
  | { kind: 'state' }
  | { kind: 'active'; service: string | null }
  | { kind: 'saveKey'; service: string; key: string }
  | { kind: 'testKey' | 'removeKey'; service: string }
  | { kind: 'bot'; botId: string; services: Record<string, boolean> }

/** Web research on the person's own key (MEP-1598). Answers are parsed by the app. */
export type ResearchWindowApi = {
  mexericaResearch(op: ResearchOp): Promise<unknown>
}
