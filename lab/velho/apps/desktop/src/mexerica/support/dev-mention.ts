// `@dev` in the composer (MEP-991): the person reports a problem to the Mexerica team themselves.
// It sends as the plain text `@dev`; the Bot then helps complete the report and shows its card.
export const DEV_MENTION = 'dev'

/** Whether the typed `@query` offers `@dev`: only where the server takes reports. */
export const offersDevMention = (query: string, ready: boolean) =>
  ready && DEV_MENTION.startsWith(query.trim().toLowerCase())
