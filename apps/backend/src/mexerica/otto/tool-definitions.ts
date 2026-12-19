// What the Bot sees of the Otto tools (MEP-1289): names, descriptions and input shapes.
export const OTTO_TOOLS = {
  accounts: 'otto_accounts',
  create: 'otto_create_post',
  edit: 'otto_edit_post',
  drafts: 'otto_drafts',
  deleteDraft: 'otto_delete_draft',
  calendar: 'otto_calendar',
  suggest: 'otto_suggest_times',
  radar: 'otto_radar',
  schedule: 'otto_schedule',
  unschedule: 'otto_unschedule',
  publish: 'otto_publish_now',
} as const

const uuid = { type: 'string', description: 'postId returned by Otto.' }
const account = { type: 'string', description: 'From otto_accounts; optional when only one.' }
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties: { accountId: account, ...properties },
  required,
  additionalProperties: false,
})
const proposal = {
  postId: uuid,
  account: { type: 'string', description: 'The account name, as otto_accounts shows it.' },
  network: { type: 'string', enum: ['x', 'linkedin', 'threads'] },
  items: {
    type: 'array',
    items: { type: 'string' },
    minItems: 1,
    maxItems: 30,
    description: 'The whole text of every part of the draft, exactly as otto_drafts returns it.',
  },
  linkedinPage: { type: ['string', 'null'], description: 'The LinkedIn page id, when it has one.' },
  images: { type: 'integer', minimum: 0, description: 'How many images the draft carries.' },
}
const proposed = ['postId', 'account', 'network', 'items']
const approval =
  'The person sees these arguments on an approval card and must approve them; it never runs without their yes, and the server checks them against the draft in Otto first.'

export const ottoToolDefinitions = [
  {
    name: OTTO_TOOLS.accounts,
    description:
      'Call first. The Otto accounts this Bot may use, with their networks (X, LinkedIn, LinkedIn pages, Threads) and status, plus the guide for writing and scheduling well.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: OTTO_TOOLS.create,
    description:
      'Otto writes a post or an X thread in the person’s voice and saves it as a draft (nothing is published). idea is a briefing, never finished text. Uses the person’s Otto credits.',
    inputSchema: obj(
      {
        idea: { type: 'string', description: 'Topic, angle, facts and audience.' },
        network: { type: 'string', enum: ['x', 'linkedin', 'threads'] },
        format: { type: 'string', enum: ['single', 'thread'], description: 'thread is X only.' },
        linkedinPageId: { type: 'string', description: 'A page id from otto_accounts.' },
        imageUrl: { type: 'string', description: 'HTTPS link to the original image.' },
      },
      ['idea', 'network'],
    ),
  },
  {
    name: OTTO_TOOLS.edit,
    description:
      'Otto rewrites a draft from an instruction ("shorter", "change the hook"), never from replacement text. Uses credits.',
    inputSchema: obj({ postId: uuid, instruction: { type: 'string' } }, ['postId', 'instruction']),
  },
  {
    name: OTTO_TOOLS.drafts,
    description: 'The most recent Otto drafts with their text.',
    inputSchema: obj({ limit: { type: 'integer', minimum: 1, maximum: 50 } }),
  },
  {
    name: OTTO_TOOLS.deleteDraft,
    description: 'Deletes one draft (only drafts; a published or scheduled post is refused).',
    inputSchema: obj({ postId: uuid }, ['postId']),
  },
  {
    name: OTTO_TOOLS.calendar,
    description:
      'The posting calendar: scheduled posts in order with local time, the busy slots and the posting window.',
    inputSchema: obj({}),
  },
  {
    name: OTTO_TOOLS.suggest,
    description: 'Free time slots to schedule on a network. Read only.',
    inputSchema: obj({
      network: { type: 'string', enum: ['x', 'linkedin', 'threads'] },
      count: { type: 'integer', minimum: 1, maximum: 10 },
      from: { type: 'string', description: 'YYYY-MM-DD' },
      preferredLocalTime: { type: 'string', description: 'HH:MM' },
    }),
  },
  {
    name: OTTO_TOOLS.radar,
    description:
      'Post radar: the person’s own X posts ranked by performance, with optional topic and period.',
    inputSchema: obj({
      query: { type: 'string' },
      period: { type: 'string', enum: ['7d', '30d', '90d', '365d'] },
      sort: { type: 'string', enum: ['engagement', 'impressions', 'recent'] },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
    }),
  },
  {
    name: OTTO_TOOLS.schedule,
    description: `Schedules a draft to be published at a time. ${approval}`,
    inputSchema: obj(
      {
        ...proposal,
        at: { type: 'string', description: 'Local time, e.g. 2026-12-22T09:30, or with offset.' },
      },
      [...proposed, 'at'],
    ),
  },
  {
    name: OTTO_TOOLS.unschedule,
    description: 'Takes scheduled posts out of the queue; the text stays as a draft.',
    inputSchema: obj({ postIds: { type: 'array', items: uuid, minItems: 1, maxItems: 20 } }, [
      'postIds',
    ]),
  },
  {
    name: OTTO_TOOLS.publish,
    description: `Publishes a draft now, publicly. ${approval}`,
    inputSchema: obj(proposal, proposed),
  },
] as const
