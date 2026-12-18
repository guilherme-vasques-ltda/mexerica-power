import type { AdminOp, SupportTicket, TicketStatus } from './contract'

/** The management panel's calls to the server's admin routes. */
export type AdminWindowApi = {
  /** A read of the server's admin routes, for the management panel. */
  mexericaAdmin(op: AdminOp): Promise<unknown>
  /** Moves a sent report between new, in review and resolved (MEP-991). */
  mexericaAdminTicketStatus(
    id: string,
    status: TicketStatus,
    fixedIn?: string,
  ): Promise<SupportTicket>
  /** One screenshot of a sent report, as a JPEG data URL. */
  mexericaAdminTicketImage(id: string, index: number): Promise<string>
  /** Opens the browser to sign the @mexericabot account in to X (MEP-1071). */
  mexericaAdminXBotConnect(): Promise<void>
}
