// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** 1,677 fictional catalog services, the size of the real one, filed like the server files them. */

const KNOWN = [
  ['gmail', 'Gmail', 'messaging'],
  ['googlecalendar', 'Google Calendar', 'meetings'],
  ['googledrive', 'Google Drive', 'document'],
  ['googlesheets', 'Google Sheets', 'document'],
  ['whatsapp', 'WhatsApp', 'messaging'],
  ['hubspot', 'HubSpot', 'sales'],
  ['zoom', 'Zoom', 'meetings'],
  ['outlook', 'Outlook', 'messaging'],
  ['dropbox', 'Dropbox', 'document'],
  ['instagram', 'Instagram', 'social'],
  ['youtube', 'YouTube', 'social'],
  ['stripe', 'Stripe', 'finance'],
  ['calendly', 'Calendly', 'meetings'],
  ['airtable', 'Airtable', 'document'],
  ['clickup', 'ClickUp', 'project-management'],
  ['shopify', 'Shopify', 'sales'],
  ['agentphone', 'AgentPhone', 'messaging'],
  ['confluence', 'Confluence', 'document'],
] as const

const TOTAL = 1677

const CATEGORIES = [
  'messaging',
  'project-management',
  'document',
  'design',
  'meetings',
  'sales',
  'finance',
  'research',
  'social',
  'media',
  'ai',
  'observability',
  'databases',
  null,
] as const
const START = [
  'Acme',
  'Bolt',
  'Cora',
  'Dune',
  'Echo',
  'Fio',
  'Gala',
  'Hexa',
  'Iris',
  'Juno',
  'Kilo',
  'Luma',
  'Mira',
  'Nexo',
  'Orla',
  'Pava',
  'Quill',
  'Rumo',
  'Sora',
  'Tide',
  'Ubi',
  'Vela',
  'Wren',
  'Xis',
  'Yara',
  'Zeta',
]
const END = [
  'Mail',
  'Desk',
  'Flow',
  'Hub',
  'Sync',
  'Base',
  'Forms',
  'Pay',
  'Chat',
  'Docs',
  'Track',
  'Cast',
  'Board',
  'Notes',
  'Data',
  'Link',
  'Ads',
  'Shop',
  'Cloud',
  'Bot',
]

/** Brand marks from Simple Icons (CC0) for the services the captures show. */
const REAL_LOGOS: Record<string, string> = {
  hubspot: 'https://cdn.simpleicons.org/hubspot/FF7A59',
}

/** A small square logo drawn in place, like the kept logos the server serves. */
const logo = (seed: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" rx="5" fill="hsl(${(seed * 47) % 360} 60% 52%)"/><circle cx="10" cy="10" r="4" fill="white"/></svg>`,
  )}`

export function catalogServices() {
  const items: {
    slug: string
    name: string
    authState: 'composio_managed'
    logoUrl: string | null
    category?: string
    description: string
  }[] = KNOWN.map(([slug, name, category], index) => ({
    slug,
    name,
    authState: 'composio_managed',
    logoUrl: REAL_LOGOS[slug] ?? (slug === 'agentphone' ? null : logo(index)),
    category,
    description: `${name} actions for agents.`,
  }))

  for (let index = 0; index < TOTAL - KNOWN.length; index++) {
    const round = index >= 520 ? ` ${String(Math.floor(index / 520) + 1)}` : ''
    const name = `${START[index % START.length]} ${END[Math.floor(index / START.length) % END.length]}${round}`
    const category = CATEGORIES[(index * 5 + Math.floor(index / 3)) % CATEGORIES.length]

    items.push({
      slug: name.toLowerCase().replace(/\s+/gu, '_'),
      name,
      authState: 'composio_managed',
      logoUrl: index % 11 === 0 ? null : logo(index + 20),
      ...(category ? { category } : {}),
      description: `${name} actions for agents.`,
    })
  }

  return items
}
