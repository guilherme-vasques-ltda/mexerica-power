import type {
  SupportDraft,
  SupportTicket,
  SupportTicketRow,
} from '../../../shared/mexerica/support-chat'

/** The support chat's calls (MEP-1970): only the signed-in person's own conversations. */
export type SupportChatWindowApi = {
  mexericaSupportChatReady(): Promise<boolean>
  mexericaSupportTickets(): Promise<SupportTicketRow[]>
  mexericaSupportTicket(id: string): Promise<SupportTicket>
  mexericaSupportTicketOpen(draft: SupportDraft): Promise<SupportTicket>
  mexericaSupportTicketWrite(id: string, draft: SupportDraft): Promise<SupportTicket>
  mexericaSupportTicketSeen(id: string): Promise<void>
}
