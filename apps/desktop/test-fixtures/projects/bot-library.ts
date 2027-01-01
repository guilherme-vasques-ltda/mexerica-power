// What the Library of the project preview shows: made-up computers, deliverables and Drive folder.
type Project = { id: string; repos: { fullName: string }[] }

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const computer = (
  project: Project | undefined,
  letter: string,
  label: string,
  state: string,
  path?: string,
) => ({
  device: letter.repeat(32),
  label,
  folder: 'default',
  ...(path && { path }),
  repos: (project?.repos ?? []).map(({ fullName }) => ({ fullName, state })),
  updatedAt: minutesAgo(30),
})

const deliverable = (projectId: string, n: number, title: string, status: string) => ({
  id: `2${String(n).repeat(7)}-1111-4111-8111-111111111111`,
  projectId,
  folder: '',
  kind: 'spec',
  title,
  status,
  link: null,
  source: { by: 'bot', userId: 'demo' },
  revision: 1,
  createdAt: minutesAgo(900),
  updatedAt: minutesAgo(n),
  canManage: true,
})

export const libraryAnswers = (project: Project | undefined) => ({
  thisComputer: computer(project, 'a', 'Notebook da Ana', 'ready', '/Users/ana/Mexerica/projeto'),
  folders: { computers: [computer(project, 'b', 'Computador do escritório', 'missing')] },
  deliverables: {
    items: project?.repos.length
      ? [
          deliverable(project.id, 1, 'Texto da página de trocas', 'in_progress'),
          deliverable(project.id, 2, 'Calendário de posts de janeiro', 'done'),
        ]
      : [],
  },
})

const folders: Record<string, string[]> = {
  '': ['Marca', 'Projetos'],
  Projetos: ['Loja Aurora'],
}

/** The project's folder is there, still empty; `gone` for one removed in Drive. */
export const driveFolderAnswer = (op: { kind: string; folder?: string }, gone: boolean) => {
  const answers: Record<string, unknown> = {
    browser: { available: true },
    browserFiles: {
      canWrite: false,
      files: [],
      folders: gone ? [] : (folders[op.folder ?? ''] ?? []),
    },
  }

  return { ok: true, value: answers[op.kind] ?? [] }
}
