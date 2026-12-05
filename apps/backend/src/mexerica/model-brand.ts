// The product name the model reads in its instructions comes from the brand, so the agent
// introduces itself and the product as Mexerica. Only the capitalized word is the name:
// identifiers such as `nuphos-tools`, `nuphos_message_metadata` and `NUPHOS_*` stay as
// they are, because the agent has to use them as written. What people wrote themselves
// (team, personal and Bot instructions) is passed through untouched.
import { BRAND_NAME } from './brand'

const PRODUCT_NAME = /\bNuphos\b(?!_)/gu
const PEOPLES_TEXT =
  /(<nuphos_instructions>[\s\S]*?<\/nuphos_instructions>|<nuphos_bot_identity>[\s\S]*?<\/nuphos_bot_identity>)/u
const INSTRUCTIONS_LEAD = 'standing instructions in Nuphos.'

export function brandForModel<T extends string | undefined>(text: T): T {
  if (text === undefined) return text

  return text
    .split(PEOPLES_TEXT)
    .map((part, index) =>
      index % 2 === 1
        ? part.replace(INSTRUCTIONS_LEAD, `standing instructions in ${BRAND_NAME}.`)
        : part.replace(PRODUCT_NAME, BRAND_NAME),
    )
    .join('') as T
}
