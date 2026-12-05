// The product name the model reads in its instructions comes from the brand, so the agent
// introduces itself and the product as Mexerica. Only the capitalized word is the name:
// identifiers such as `nuphos-tools`, `nuphos_message_metadata` and `NUPHOS_*` stay as
// they are, because the agent has to use them as written. What people wrote themselves
// (team, personal and Bot instructions) is passed through untouched.
import { BRAND_NAME } from './brand'

// Not inside an address, a path or a field's value (a URL, an ARN, `label=…`): those reach
// the model as data and must stay as they are.
const PRODUCT_NAME = /(?<![\w/:.@=-])Nuphos\b(?![_/])/gu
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

function brandDescriptions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(brandDescriptions)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      key === 'description' && typeof field === 'string'
        ? brandForModel(field)
        : brandDescriptions(field),
    ]),
  )
}

/** Tool modules whose definitions the model reads with every description branded. */
export function brandModules<M extends { definitions: readonly unknown[] }>(modules: M[]): M[] {
  return modules.map((module) => ({
    ...module,
    definitions: module.definitions.map(brandDescriptions),
  }))
}

/** An MCP surface as the model reads it: its instructions and every description branded. */
export function brandSurface<
  S extends { instructions: string; toolDefinitions: readonly unknown[] },
>(surface: S): S {
  return {
    ...surface,
    instructions: brandForModel(surface.instructions),
    toolDefinitions: surface.toolDefinitions.map(brandDescriptions),
  }
}
