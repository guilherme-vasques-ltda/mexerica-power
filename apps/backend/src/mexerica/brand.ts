export const BRAND_NAME = 'Mexerica'
export const PLUGINS_BRAND_NAME = `${BRAND_NAME} Plugins`
export const downloadPage: { url?: string } = {}

const PLUGINS_PRODUCT_WORD = /(?<![\w./-])Composio(?:(?![\w/-]|\.\w)|(?=-managed\b))/g

export function pluginsBrandText(text: string): string {
  return text.replace(PLUGINS_PRODUCT_WORD, PLUGINS_BRAND_NAME)
}
