import type {
  SupportCapabilities,
  SupportEdits,
  SupportFacts,
  SupportReport,
} from '../../../shared/mexerica/support'
import type { AdminWindowApi } from '../admin/window-api'

/** The report card's calls (MEP-991), with Management's, where the reports are followed. */
export type SupportWindowApi = AdminWindowApi & {
  mexericaSupportCapabilities(): Promise<SupportCapabilities>
  mexericaSupportFacts(): Promise<SupportFacts>
  mexericaSupportReport(id: string): Promise<SupportReport>
  /** The person's own decision on a report card: only Send sends it, with the marked screenshots. */
  mexericaSupportDecide(
    id: string,
    decision: 'send' | 'dismiss',
    images?: string[],
    edits?: SupportEdits,
  ): Promise<SupportReport>
}
