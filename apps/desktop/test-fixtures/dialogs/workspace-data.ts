// Isolated copy data for the dialogs preview, with made-up folders and branches.
export const worktree = {
  id: 'w1',
  sessionId: 's1',
  runtimeId: 'r1',
  projectId: 'p1',
  projectKey: 'loja',
  repositoryId: 'repo1',
  sourceRoot: '/projetos/loja',
  relativeProjectPath: '.',
  worktreeRoot: '/projetos/copias/loja-ajuste-cardapio',
  workspacePath: '/projetos/copias/loja-ajuste-cardapio',
  branch: 'mep/ajuste-cardapio',
  baseBranch: 'main',
  baseCommit: 'a41f9c2e8d7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c',
  createdAt: 0,
  state: 'ready' as const,
}
export const worktreeStatus = {
  ...worktree,
  head: 'c88e01d4b2a3f5e6d7c8b9a0e1f2d3c4b5a6e7f8',
  dirty: true,
  staged: 1,
  modified: 3,
  untracked: 2,
  ignored: 4,
  ahead: 2,
  behind: 1,
  conflicts: [] as string[],
  operation: null as 'rebase' | 'other' | null,
  locked: false,
  missing: false,
}

export const setId = 'set1'
const member = (name: string) => ({
  ...worktree,
  id: name,
  sessionId: 's2',
  sourceRoot: `/projetos/padaria/${name}`,
  worktreeRoot: `/projetos/copias/padaria-cardapio/${name}`,
  workspacePath: `/projetos/copias/padaria-cardapio/${name}`,
  branch: 'mep/cardapio-de-verao',
  setId,
})

export const members = [member('site'), member('api'), member('app')]
const clean = { ...worktreeStatus, dirty: false, staged: 0, modified: 0, untracked: 0, ahead: 0 }
const statuses = [
  { ...worktreeStatus, behind: 0 },
  { ...clean, ahead: 1, behind: 0 },
  { ...clean, behind: 0 },
]
const answers: Record<string, unknown> = {
  'project-workspaces:project': {
    id: 'p2',
    projectKey: 'padaria',
    path: '/projetos/padaria',
    baseBranch: null,
  },
  'project-workspaces:list': [],
  'project-workspaces:repositories': ['site', 'api', 'app'].map((name) => ({
    name,
    branch: 'main',
  })),
  'project-workspaces:set-status': {
    set: { id: setId, members },
    members: members.map((item, index) => ({
      id: item.id,
      status: { ...statuses[index], id: item.id, branch: item.branch },
      closed: false,
    })),
  },
}

export const projectWorkspace = (channel: unknown) => answers[String(channel)] ?? true
