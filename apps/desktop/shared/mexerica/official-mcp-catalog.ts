/**
 * The official MCP servers a person signs in to with their own account (MEP-1032), as the server
 * lists them. The app never sees a provider's token, only the connection and its allowed Bots.
 */
export const OFFICIAL_MCP_IDS = [
  'titanos',
  'otto',
  'visor',
  'higgsfield',
  'helium10',
  'junglescout',
  'conty',
  'himetrica',
  'dinzo',
  'keepa',
  'confluence',
  'rankagents',
  'bling',
  'monid',
  'clerk',
  'neon',
  'trello',
  'treg',
  'basecamp',
  'bitbucket',
  'mailchimp',
  'monday',
  'granola',
  'cal',
  'tally',
  'beehiiv',
  'googlesheets',
] as const

export type OfficialMcpId = (typeof OFFICIAL_MCP_IDS)[number]

const NAMES: Record<OfficialMcpId, string> = {
  titanos: 'Titanos',
  otto: 'Otto Doti',
  visor: 'Visor Finance',
  higgsfield: 'Higgsfield',
  helium10: 'Helium 10',
  junglescout: 'Jungle Scout',
  conty: 'Conty',
  himetrica: 'Himetrica',
  dinzo: 'Dinzo',
  keepa: 'Keepa',
  confluence: 'Confluence',
  rankagents: 'Rank Agents',
  bling: 'Bling',
  monid: 'Monid',
  clerk: 'Clerk',
  neon: 'Neon',
  trello: 'Trello',
  treg: 'Treg',
  basecamp: 'Basecamp',
  bitbucket: 'Bitbucket Cloud',
  mailchimp: 'Mailchimp',
  monday: 'monday.com',
  granola: 'Granola',
  cal: 'Cal.com',
  tally: 'Tally',
  beehiiv: 'beehiiv',
  googlesheets: 'Google Sheets',
}

/** The provider's own name, the same in every language. */
export const officialMcpName = (id: OfficialMcpId): string => NAMES[id]

/** The Connectors grid's category for each card (ids of `catalog-categories.ts`). */
export type OfficialMcpCategory =
  | 'sales'
  | 'social'
  | 'finance'
  | 'media'
  | 'research'
  | 'document'
  | 'infrastructure'
  | 'project-management'
  | 'source-control'
  | 'meetings'

const CATEGORY: Record<OfficialMcpId, OfficialMcpCategory> = {
  titanos: 'sales',
  otto: 'social',
  visor: 'finance',
  higgsfield: 'media',
  helium10: 'sales',
  junglescout: 'sales',
  conty: 'social',
  himetrica: 'research',
  dinzo: 'finance',
  keepa: 'research',
  confluence: 'document',
  rankagents: 'research',
  bling: 'sales',
  monid: 'research',
  clerk: 'infrastructure',
  neon: 'infrastructure',
  trello: 'project-management',
  treg: 'research',
  basecamp: 'project-management',
  bitbucket: 'source-control',
  mailchimp: 'sales',
  monday: 'project-management',
  granola: 'meetings',
  cal: 'meetings',
  tally: 'document',
  beehiiv: 'sales',
  googlesheets: 'document',
}

export const officialMcpCategory = (id: OfficialMcpId): OfficialMcpCategory => CATEGORY[id]
