import type { ResearchOp } from '../../../shared/mexerica/research.ts'

export type { MonitoredSourceConfig, ResearchOp } from '../../../shared/mexerica/research.ts'

/** Web research on the person's own key (MEP-1598). Answers are parsed by the app. */
export type ResearchWindowApi = {
  mexericaResearch(op: ResearchOp): Promise<unknown>
}
