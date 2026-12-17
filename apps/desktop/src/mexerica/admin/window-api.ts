import type { AdminOp, SupportTicket, TicketStatus } from './contract'

/** The management panel's calls to the server's admin routes. */
export type AdminWindowApi = {
  /** A read of the server's admin routes, for the management panel. */
  mexericaAdmin(op: AdminOp): Promise<unknown>
  /** Moves a sent report between new, in review and resolved (MEP-991). */
  mexericaAdminTicketStatus(id: string, status: TicketStatus): Promise<SupportTicket>
}
