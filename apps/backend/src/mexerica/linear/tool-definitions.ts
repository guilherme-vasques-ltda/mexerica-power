// What the Bot sees of the native Linear tools: names, short descriptions and input shapes.
export const LINEAR_TOOLS = {
  accounts: 'linear_accounts',
  searchIssues: 'linear_search_issues',
  getIssue: 'linear_get_issue',
  listComments: 'linear_list_comments',
  myIssues: 'linear_my_issues',
  teamContext: 'linear_team_context',
  listProjects: 'linear_list_projects',
  getProject: 'linear_get_project',
  listCycles: 'linear_list_cycles',
} as const

export type LinearToolName = (typeof LINEAR_TOOLS)[keyof typeof LINEAR_TOOLS]

const account = {
  type: 'string',
  description: 'From linear_accounts; optional when only one account is available.',
}
const first = { type: 'integer', minimum: 1, maximum: 50, description: 'Page size, default 20.' }
const after = { type: 'string', description: 'Cursor from pageInfo.nextCursor.' }
const base = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties: { accountId: account, ...properties },
  required,
  additionalProperties: false,
})

export const linearToolDefinitions = [
  {
    name: LINEAR_TOOLS.accounts,
    description:
      'Call first. Lists the Linear accounts this Bot may use, with their ids, organizations, viewer, teams and allowed verbs, plus a short guide. Pass accountId from here when more than one is available.',
    inputSchema: base({}),
  },
  {
    name: LINEAR_TOOLS.searchIssues,
    description:
      'Searches issues by text or filters (team, project, cycle, assignee, state type, label, priority, updated since). Returns compact issues and a cursor. First is at most 50.',
    inputSchema: base({
      text: { type: 'string', maxLength: 300 },
      team: { type: 'string', description: 'Team key or id.' },
      project: { type: 'string', description: 'Project id.' },
      cycle: { type: 'string', description: 'Cycle id.' },
      assignee: { type: 'string', description: 'Member id.' },
      stateType: {
        type: 'string',
        enum: ['backlog', 'unstarted', 'started', 'completed', 'canceled', 'triage'],
      },
      label: { type: 'string', description: 'Label id or name.' },
      priority: { type: 'integer', minimum: 0, maximum: 4 },
      updatedSince: { type: 'string', description: 'ISO 8601 date.' },
      orderBy: {
        type: 'string',
        enum: ['updated_desc', 'updated_asc', 'created_desc', 'created_asc', 'priority'],
      },
      first,
      after,
    }),
  },
  {
    name: LINEAR_TOOLS.getIssue,
    description:
      'Gets one issue by identifier (like MEX-123) or Linear URL: description, state, assignee, labels, cycle, project, parent/children, relations and attachments.',
    inputSchema: base(
      { issue: { type: 'string', description: 'Identifier like MEX-123 or a Linear issue URL.' } },
      ['issue'],
    ),
  },
  {
    name: LINEAR_TOOLS.listComments,
    description:
      'Lists one issue’s comments with ids, authors and times. Paginate with after; reply to a comment with linear_comment and parentId.',
    inputSchema: base(
      {
        issue: { type: 'string', description: 'Identifier like MEX-123 or a Linear issue URL.' },
        first,
        after,
      },
      ['issue'],
    ),
  },
  {
    name: LINEAR_TOOLS.myIssues,
    description:
      'Lists issues assigned to the owner of this Linear account, compact and paginated.',
    inputSchema: base({ first, after }),
  },
  {
    name: LINEAR_TOOLS.teamContext,
    description:
      'Gets one team’s states, labels and members in a single call. Pass the team key or id from linear_accounts.',
    inputSchema: base(
      { team: { type: 'string', description: 'Team key or id from linear_accounts.' } },
      ['team'],
    ),
  },
  {
    name: LINEAR_TOOLS.listProjects,
    description:
      'Lists projects with state, health, progress, dates, url and milestones. Compact and paginated.',
    inputSchema: base({ first, after }),
  },
  {
    name: LINEAR_TOOLS.getProject,
    description: 'Gets one project’s state, progress, lead, milestones and latest updates.',
    inputSchema: base({ project: { type: 'string', description: 'Project id or slug.' } }, [
      'project',
    ]),
  },
  {
    name: LINEAR_TOOLS.listCycles,
    description:
      'Lists a team’s cycles with dates and progress, and its active cycle when team is given. Pass team key or id.',
    inputSchema: base(
      {
        team: { type: 'string', description: 'Team key or id; omit for all cycles.' },
        first,
        after,
      },
      [],
    ),
  },
] as const
