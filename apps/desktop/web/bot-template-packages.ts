// For electron/agent/bot-templates.ts, which asks first whether a template is a whole package.
/** Every folder of electron/mexerica/bot-packages/packages (scripts/mexerica/web-packages.test.mjs). */
export const PACKAGE_IDS = [
  'contabilidade-brasil',
  'gestao-tributaria-br',
  'humanana',
  'mexerica-games',
  'mexerica-motion',
]

export const botPackageBundle = (id: string) =>
  PACKAGE_IDS.includes(id)
    ? import('../electron/mexerica/bot-packages/catalog.ts').then((catalog) =>
        catalog.botPackageBundle(id),
      )
    : undefined
