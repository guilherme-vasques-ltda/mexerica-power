/**
 * The face and name chosen in the first-run tour by someone with no AI yet, kept until their
 * first Bot is made, so the New Bot form opens with them instead of asking again.
 */
export type FirstBotDraft = { name: string; avatar: string }

let draft: FirstBotDraft | null = null

export const rememberFirstBotDraft = (next: FirstBotDraft) => {
  draft = next
}

export const peekFirstBotDraft = () => draft

export const clearFirstBotDraft = () => {
  draft = null
}
