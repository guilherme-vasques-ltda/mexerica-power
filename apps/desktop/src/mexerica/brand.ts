// The name people see. The code this app is built on writes its UI text with the
// upstream product word; the translation function in `i18n/index.ts` passes every
// text through here, so the brand is set in one place and the upstream sources
// stay as they are.

import { BRAND_NAME, pluginsBrandText } from '../../../backend/src/mexerica/brand.ts'

import { MEXERICA_ENGINE_ENABLED } from './availability.ts'

export {
  appLink,
  BRAND_NAME,
  PLUGINS_BRAND_NAME,
  pluginsBrandText,
} from '../../../backend/src/mexerica/brand.ts'

// The product word on its own, also when a translation joins a word to it with a hyphen
// (`Nuphos-Bot`, `Nuphos-এ`). Identifiers, file names, hosts and env names that merely
// contain it (`NuphosDashboard`, `nuphos-agent.log`, `Nuphos-Setup.exe`, `NUPHOS_API_URL`)
// are not text about the product and are left alone.
const PRODUCT_WORD = /(?<![\w.-])Nuphos(?!\w|\.\w|-[\w-]*\.\w)/g

export const ENGINE_BRAND_NAME = `${BRAND_NAME} Engine`

// The engine runs underneath as OpenCode; people see it as the product's own.
const ENGINE_WORD = /(?<![\w./-])OpenCode(?: Zen)?(?![\w/-])/g

// The terminal command that has a Mexerica twin. The Discord slash command and the sign-in
// issuer carry the old word on the wire, so they are not rewritten.
const CLI_COMMAND = /(?<![\w./:-])nuphos(?= (?:update|vault)\b)/g

/** UI text with the upstream product word shown as the brand name. */
export function brandText(text: string, engineEnabled = MEXERICA_ENGINE_ENABLED): string {
  const branded = pluginsBrandText(text.replace(PRODUCT_WORD, BRAND_NAME))
  const labelled = engineEnabled ? branded : branded.replace(ENGINE_WORD, ENGINE_BRAND_NAME)

  return labelled.replace(CLI_COMMAND, 'mexerica')
}
