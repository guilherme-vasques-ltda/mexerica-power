// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const account = 'sample-account'
export const policies = [
  { agent: 'sample-explicit', policy: { mode: 'all', effects: [], revision: 1 } },
  {
    agent: 'sample-inherited',
    policy: { mode: 'selected', effects: ['read'], revision: 0, inherited: true },
  },
  { agent: 'sample-no-access', policy: { mode: 'none', effects: [], revision: 1 } },
]

export const action = (name, effects) => ({
  name,
  effects,
  description: `Sample action ${name}`,
  verified: true,
  inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
})

export function listing(revision, actions) {
  return {
    account,
    connection: 'sample-connection',
    source: 'sample-source',
    revision,
    pages: [
      { requestedPageToken: null, nextPageToken: 'second', actions: actions.slice(0, 1) },
      { requestedPageToken: 'second', actions: actions.slice(1) },
    ],
  }
}

export const beforeAccess = listing(1, [
  action('inspect_project', ['read']),
  action('old_list', ['read']),
])
export const afterAccess = listing(2, [
  action('inspect_project', ['edit']),
  action('new_list', ['read']),
])

export const beforeSkill = {
  account,
  skill: 'sample-skill',
  origin: 'sample-catalog',
  version: 'sample-v1',
  files: [
    { path: 'SKILL.md', text: 'Collect a sample resource and summarize the selected items.' },
    { path: 'old.md', text: 'Old instructions for the example.' },
  ],
}
export const afterSkill = {
  ...beforeSkill,
  version: 'sample-v2',
  files: [
    { path: 'SKILL.md', text: 'Summarize the selected items using the new sample checklist.' },
    { path: 'references/checklist.md', text: 'Check the sample title and date.' },
  ],
}

const catalog = {
  figma: {
    'read-file': ['FIGMA_GET_FILE_JSON', 'get_design_context'],
    'read-selection': [undefined, 'get_design_context_for_selection'],
    'render-node': ['FIGMA_RENDER_IMAGES_OF_FILE_NODES', 'get_screenshot'],
    'edit-file': [undefined, 'edit_design_sample'],
  },
  canva: {
    'find-designs': ['CANVA_LIST_USER_DESIGNS', 'search-designs'],
    'read-design': ['CANVA_FETCH_DESIGN_METADATA_AND_ACCESS_INFORMATION', 'get-design'],
    'export-design': ['CANVA_POST_EXPORTS', 'export-design'],
    'edit-design': [undefined, 'edit-design-sample'],
  },
}

export const capabilities = Object.fromEntries(
  Object.entries(catalog).map(([provider, items]) => [provider, Object.keys(items)]),
)
export const actions = Object.entries(catalog).flatMap(([provider, items]) =>
  Object.entries(items).flatMap(([capability, [composio, official]]) => {
    const entries = Object.entries({ composio, official }).filter(([, name]) => name)

    return entries.map(([origin, name]) => ({ provider, capability, origin, name }))
  }),
)

const receipts = [
  ['figma', 'composio', 'FIGMA_GET_FILE_JSON', 'completed', 'sample-file'],
  ['figma', 'official', 'get_design_context', 'completed', 'sample-file'],
  ['figma', 'official', 'get_design_context_for_selection', 'denied', 'sample-selection'],
  ['figma', 'composio', 'FIGMA_RENDER_IMAGES_OF_FILE_NODES', 'completed', 'sample-node'],
  ['figma', 'official', 'get_screenshot', 'incomplete', 'sample-node'],
  ['canva', 'composio', 'CANVA_LIST_USER_DESIGNS', 'completed', 'sample-library'],
  ['canva', 'official', 'search-designs', 'completed', 'sample-library'],
  [
    'canva',
    'composio',
    'CANVA_FETCH_DESIGN_METADATA_AND_ACCESS_INFORMATION',
    'completed',
    'sample-design',
  ],
  ['canva', 'official', 'get-design', 'completed', 'sample-design'],
  ['canva', 'composio', 'CANVA_POST_EXPORTS', 'incomplete', 'sample-design'],
  ['canva', 'official', 'export-design', 'completed', 'sample-design'],
]

export const probes = receipts.map(([provider, origin, name, result, target], index) => ({
  account,
  provider,
  origin,
  capability: actions.find(
    (item) => item.provider === provider && item.origin === origin && item.name === name,
  )?.capability,
  action: name,
  result,
  target,
  receipt: result === 'completed' ? `sample-receipt-${index + 1}` : undefined,
}))
