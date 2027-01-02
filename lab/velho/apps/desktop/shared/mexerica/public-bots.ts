export type PublicBotsWindowApi = {
  /** Whether the server lets teammates bring a person's public Bot into their chats (MEP-207). */
  mexericaPublicBotsAvailable(): Promise<boolean>
}

/** The server announces `publicBots: 1` while they are on; an older one, or one with them off, says nothing. */
export const serverOffersPublicBots = (value: unknown) => value === 1
