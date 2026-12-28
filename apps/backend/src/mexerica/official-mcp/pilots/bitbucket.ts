import { rovo } from '../providers-confluence'

import type { OfficialMcpProvider } from '../provider-types'

const readTools = new Set([
  'listBitbucketWorkspaces',
  'getBitbucketWorkspace',
  'listBitbucketRepositories',
  'getBitbucketRepository',
  'listBitbucketRepoPullRequests',
  'getBitbucketRepoPullRequest',
  'listBitbucketRepoPullRequestTasks',
])

export const bitbucket: OfficialMcpProvider = {
  ...rovo,
  broadOnly: false,
  namedOnly: true,
  id: 'bitbucket',
  name: 'Bitbucket Cloud',

  scopes: ['read:bitbucket:agent-interface', 'write:bitbucket:agent-interface', 'offline_access'],
  readTools,
  writeTools: new Set(['createBitbucketRepoPullRequest', 'createBitbucketRepoPullRequestTask']),
  pilot: {
    granted: (name, scopes) =>
      scopes.includes(
        readTools.has(name) ? 'read:bitbucket:agent-interface' : 'write:bitbucket:agent-interface',
      ),
  },
}
