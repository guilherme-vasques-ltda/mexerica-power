// A single secret the person types goes to their Vault, never the chat. The server marks the
// card; an app that can save to the Vault does (Desktop, iOS and Android), and an older one
// draws the file card it always drew, so neither side needs the other's version.

/** Where a card that asks for one secret saves it, on an app that can. */
export const SECRET_DESTINATION = 'vault'

/** The mark on a credential card that asks for one secret, and nothing on any other. */
export function vaultDestination(input: {
  category?: unknown
  secretName?: unknown
  fields?: unknown
}): { secretDestination?: typeof SECRET_DESTINATION } {
  return input.category === 'credential' &&
    typeof input.secretName === 'string' &&
    input.fields === undefined
    ? { secretDestination: SECRET_DESTINATION }
    : {}
}

/** What every agent, on every runtime, is told about secrets in `request_user_decision`. */
export const VAULT_SECRET_DESCRIPTION =
  'For an API key, token, password or other secret only the user can type, use category `credential` with `secretName`, never a chat question: when the user wants to store one, and when the task needs one that vault_list does not list. ' +
  'The Desktop, iOS and Android apps show a masked input that saves the value to their Vault (an older app writes it to a file on this runtime instead), so it never enters the conversation or your context. ' +
  'Never ask the user to paste a secret into chat, and if they paste one anyway, do not repeat it: offer this card. '
