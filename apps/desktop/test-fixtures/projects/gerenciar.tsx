// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Preview of the project management list with made-up projects: /gerenciar.html, ?dark, ?empty,
// and ?projeto for one project's page (?semPasta, ?renomeada for its Drive folder).
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

const params = new URLSearchParams(location.search)
const theme = params.has('dark') ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', 'pt-BR')
document.documentElement.classList.add(theme)

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString()
const project = (n: number, fields: Record<string, unknown>): Record<string, unknown> => ({
  id: `00000000-0000-4000-8000-00000000000${String(n)}`,
  folder: `Mexerica/projeto-${String(n)}`,
  instructions: '',
  memberIds: [],
  createdBy: 'demo',
  canEdit: true,
  revision: 1,
  visibility: 'team',
  repos: [],
  ...fields,
})
const projects = [
  project(1, {
    name: 'Loja Aurora',
    category: 'ecommerce',
    repos: [
      { fullName: 'exemplo-ltda/loja-web', branch: 'main', useWithBots: true },
      { fullName: 'exemplo-ltda/loja-api', branch: 'main', useWithBots: true },
      { fullName: 'exemplo-ltda/loja-legado', branch: 'release', useWithBots: false },
    ],
    instructions: 'Use pnpm. Rode os testes antes de abrir o PR.',
    updatedAt: new Date().toISOString(),
  }),
  project(2, {
    name: 'App Entregas',
    category: 'development',
    repos: [{ fullName: 'exemplo-ltda/entregas-app', branch: 'develop' }],
    updatedAt: day(1),
  }),
  project(3, {
    name: 'Site Institucional',
    ...(params.has('semPasta') ? {} : { driveFolder: 'Clientes/Aurora' }),
    category: { name: 'Marca da Aurora' },
    repos: [{ fullName: 'exemplo-ltda/site', branch: 'main' }],
    visibility: 'private',
    updatedAt: day(3),
  }),
  project(4, {
    name: 'Financeiro',
    repos: [
      { fullName: 'exemplo-ltda/fin-core', branch: 'main' },
      { fullName: 'exemplo-ltda/fin-relatorios', branch: 'main' },
      { fullName: 'exemplo-ltda/fin-integracoes', branch: 'main' },
    ],
    visibility: 'members',
    canEdit: false,
    updatedAt: day(12),
  }),
  project(5, { name: 'Pesquisa de mercado', updatedAt: day(40) }),
]

Object.assign(window, {
  api: {
    mexericaProjects: (_team: string, op: { kind: string }) => {
      const moved = params.has('movida')
      const here = {
        device: 'a'.repeat(32),
        label: 'Notebook da Ana',
        folder: moved ? 'moved' : 'chosen',
        path: moved ? null : '/Users/ana/Projetos/loja-aurora',
        repos: [
          { fullName: 'exemplo-ltda/loja-web', state: moved ? 'missing' : 'ready' },
          { fullName: 'exemplo-ltda/loja-api', state: moved ? 'missing' : 'ready' },
          { fullName: 'exemplo-ltda/loja-legado', state: 'missing' },
        ],
      }
      const answers: Record<string, unknown> = {
        capabilities: {
          projects: 1,
          projectManagement: 1,
          reposForBots: 1,
          projectFolders: 1,
          projectDriveFolder: 1,
          projectOwnFolder: 1,
          ...(!params.has('antigo') ? { projectCategories: 1 } : {}),
        },
        list: {
          projects: params.has('empty')
            ? []
            : params.has('antigo')
              ? projects.map(({ category: _, ...project }) => project)
              : projects,
        },
        thisComputer: here,
        folders: {
          computers: [
            { ...here, updatedAt: new Date().toISOString() },
            {
              device: 'b'.repeat(32),
              label: 'Computador do escritório',
              folder: 'default',
              repos: here.repos.map((repo) => ({ ...repo, state: 'ready' })),
              updatedAt: day(1),
            },
            {
              device: 'c'.repeat(32),
              label: 'Mac mini',
              folder: 'moved',
              repos: here.repos.map((repo) => ({ ...repo, state: 'missing' })),
              updatedAt: day(6),
            },
          ],
        },
      }

      return Promise.resolve({ ok: true, value: answers[op.kind] ?? null })
    },
    mexericaDrive: (_team: string, op: { kind: string; folder?: string }) => {
      const folders: Record<string, string[]> = params.has('renomeada')
        ? {}
        : {
            '': ['Clientes', 'Marca'],
            Clientes: ['Aurora', 'Estrela'],
            'Clientes/Aurora': ['Fotos'],
          }

      return Promise.resolve({
        ok: true,
        value:
          op.kind === 'browser'
            ? { available: true }
            : op.kind === 'browserFiles'
              ? { canWrite: false, files: [], folders: folders[op.folder ?? ''] ?? [] }
              : [],
      })
    },
    atlasListGithubInstallations: () => Promise.resolve([{ installationId: 1 }]),
    atlasListGithubRepositories: () =>
      Promise.resolve([{ fullName: 'exemplo-ltda/site', defaultBranch: 'main', archived: false }]),
  },
})

const { queryClient } = await import('../../src/lib/query/client')
const { CurrentUserContext } = await import('../../src/hooks/useCurrentUser')
const { ProjectManagement } = await import('../../src/mexerica/projects/ProjectManagement')
const { ProjectPage } = await import('../../src/mexerica/projects/ProjectPage')

await import('../../src/index.css')
await import('../../src/mexerica/theme/classic.css')
if (params.has('classico')) document.documentElement.dataset.mexericaStyle = 'classic'

const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <CurrentUserContext.Provider
      value={{ id: 'demo', name: 'Ana', username: 'demo', email: 'demo@example.invalid' }}
    >
      <div className="flex min-h-screen bg-appBg text-main">
        <main className="m-2 flex flex-1 rounded-2xl border border-main bg-main">
          {params.has('novo') || params.has('projeto') ? (
            <ProjectPage
              teamId="demo"
              projectId={params.has('novo') ? undefined : String(projects[2]?.id)}
              onNavigate={() => undefined}
            />
          ) : (
            <ProjectManagement teamId="demo" />
          )}
        </main>
      </div>
    </CurrentUserContext.Provider>
  </QueryClientProvider>,
)
