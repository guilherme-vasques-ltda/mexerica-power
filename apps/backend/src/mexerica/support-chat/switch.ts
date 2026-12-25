// One switch for the whole support chat. Off, the person's routes, the operator's operations and the
// notices all stop; what was written stays and shows again once it is back on.
import { config } from '@/config'
import { supportChatAvailable } from '@/config/mexerica-support-tickets'

export const supportChatOn = () =>
  supportChatAvailable(config.mexericaSupportTickets, config.mexericaGestao)
