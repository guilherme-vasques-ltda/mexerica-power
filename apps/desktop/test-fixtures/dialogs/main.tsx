// Dialogs with made-up data, for screenshots: vite --config vite.dialogs-preview.config.mjs
// Open ?d=<name>&theme=light|dark&style=classic. Without ?d, the page lists every name.
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'

import type { ReactNode } from 'react'

const params = new URLSearchParams(location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

localStorage.setItem('nuphos.locale', params.get('lang') ?? 'pt-BR')
localStorage.setItem('nuphos.theme', theme)
document.documentElement.classList.add(theme)

const OLD = 'a41f9c2e8d7b6a5c4d3e2f1a0b9c8d7e6f5a4b3c'
const NEW = 'c88e01d4b2a3f5e6d7c8b9a0e1f2d3c4b5a6e7f8'
const update = (name: string, status: 'update_available' | 'up_to_date') => ({
  name,
  repo: 'exemplo-org/skills',
  ref: null,
  path: `skills/${name}`,
  installedCommit: OLD,
  latestCommit: status === 'update_available' ? NEW : OLD,
  status,
  edited: false,
  changes:
    status === 'update_available'
      ? { added: ['reference/spacing.md'], changed: ['SKILL.md'], removed: [] }
      : { added: [], changed: [], removed: [] },
  problem: null,
})
const known: Record<string, (...args: unknown[]) => unknown> = {
  teamSkillsGithubUpdates: () => ({
    updates:
      params.get('d') === 'skill-updates-empty'
        ? [update('pdf', 'up_to_date'), update('planilhas', 'up_to_date')]
        : [update('impeccable', 'update_available'), update('pdf', 'up_to_date')],
  }),
  designsList: () => [
    {
      id: 'd1',
      name: 'Site da padaria',
      pages: [{ id: 'p1', name: 'Início' }],
      updatedAt: new Date().toISOString(),
    },
  ],
  atlasGetSlackInstallation: () => null,
  atlasListTeamMembers: () => [
    { id: 'u1', name: 'Ana Souza', username: 'ana', role: 'ADMINISTRATOR' },
  ],
}
const api = new Proxy(known, {
  get:
    (target, key: string) =>
    (...args: unknown[]) =>
      Promise.resolve(target[key]?.(...args) ?? null),
})

Object.assign(window, { api })
await import('../../src/index.css')
if (params.get('style') === 'classic') {
  await import('../../src/mexerica/theme/classic.css')
  document.documentElement.setAttribute('data-mexerica-style', 'classic')
}
const { queryClient } = await import('../../src/lib/query/client')
const { ToastProvider } = await import('../../src/components/ui/ToastProvider')
const { Modal } = await import('../../src/components/Modal')
const { Button } = await import('../../src/components/ui/button')
const { AppAlertDialog } = await import('../../src/components/ui/alert-dialog')
const { GithubSkillUpdatesDialog } = await import('../../src/views/skills/GithubSkillUpdatesDialog')
const { LinkSkillDialog } = await import('../../src/mexerica/skill-links/LinkSkillDialog')
const { BroadConsentDialog } = await import('../../src/mexerica/official-mcp/OfficialMcpCards')
const { AskAgentDialog, RenamePageDialog } = await import('../../src/design/canvas/dialogs')
const { AddToDesignDialog } = await import('../../src/components/agent/artifacts/AddToDesignDialog')
const { InviteMemberModal } = await import('../../src/views/members/InviteMemberModal')
const { WatchDestinationDialog } = await import('../../src/views/monitoring/WatchDestinationDialog')
const { PoweredByInstaBox } = await import('../../src/views/onboarding/tour/PoweredByInstaBox')
const { WorktreeActions } = await import('../../src/mexerica/project-workspaces/WorktreeActions')
const { PanelEditorModal } = await import('../../src/dashboards/PanelEditorModal')
const { AlertModal } = await import('../../src/dashboards/AlertModal')
const { AvatarCropDialog } = await import('../../src/views/settings/AvatarCropDialog')

const canvas = document.createElement('canvas')

canvas.width = 320
canvas.height = 320
const paint = canvas.getContext('2d')

if (paint) {
  paint.fillStyle = '#F2E7D3'
  paint.fillRect(0, 0, 320, 320)
  paint.fillStyle = '#F58A1F'
  paint.beginPath()
  paint.arc(160, 170, 90, 0, Math.PI * 2)
  paint.fill()
}
const photo = await new Promise<File>((resolve) => {
  canvas.toBlob((blob) => resolve(new File([blob ?? new Blob()], 'foto.png')), 'image/png')
})
const panel = {
  id: 'p1',
  title: 'Pedidos por hora',
  kind: 'chart',
  code: 'return []',
  layout: { x: 0, y: 0, w: 6, h: 4 },
}

const worktree = {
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
  baseCommit: OLD,
  createdAt: 0,
  state: 'ready' as const,
}
const worktreeStatus = {
  id: 'w1',
  branch: 'mep/ajuste-cardapio',
  head: NEW,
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
const noop = () => {}
const asyncNoop = () => Promise.resolve(true)

const entries: Record<string, ReactNode> = {
  'skill-updates': (
    <GithubSkillUpdatesDialog teamId="demo" scope="team" disabled={false} onUpdated={noop} />
  ),
  'skill-updates-empty': (
    <GithubSkillUpdatesDialog teamId="demo" scope="team" disabled={false} onUpdated={noop} />
  ),
  'link-skill': (
    <LinkSkillDialog teamId="demo" scope="team" name="pdf" open onClose={noop} onLinked={noop} />
  ),
  'broad-consent': (
    <BroadConsentDialog
      provider={{ id: 'notion', name: 'Notion', available: true } as never}
      onAccept={noop}
      onClose={noop}
    />
  ),
  'ask-agent': <AskAgentDialog screens={['Início', 'Cardápio']} onClose={noop} onSend={noop} />,
  'rename-page': <RenamePageDialog name="Cardápio" onClose={noop} onSave={noop} />,
  'add-to-design': (
    <AddToDesignDialog
      teamId="demo"
      sessionId={null}
      version={
        {
          artifactId: 'cardapio',
          title: 'Cardápio de verão',
          kind: 'html',
          content: '<p>Exemplo</p>',
          toolCallId: 't1',
          version: 1,
        } as never
      }
      onClose={noop}
      onAdded={noop}
    />
  ),
  'invite-member': (
    <InviteMemberModal
      open
      submitting={false}
      email="bruno@exemplo.com"
      onEmailChange={noop}
      role={'MEMBER' as never}
      onRoleChange={noop}
      onClose={noop}
      onSubmit={noop}
    />
  ),
  confirm: (
    <AppAlertDialog
      open
      title="Arquivar a conversa “Plano de vendas”?"
      description="Ela sai da lista, e você pode trazê-la de volta em Arquivadas."
      confirmLabel="Arquivar"
      onConfirm={noop}
      onClose={noop}
    />
  ),
  'confirm-destructive': (
    <AppAlertDialog
      open
      destructive
      title="Apagar o Bot “Suporte”?"
      description="As conversas dele também serão apagadas. Isso não pode ser desfeito."
      confirmLabel="Apagar Bot"
      onConfirm={noop}
      onClose={noop}
    />
  ),
  'modal-basic': (
    <Modal
      open
      onClose={noop}
      title="Renomear conexão"
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button variant="secondary" size="sm">
            Cancelar
          </Button>
          <Button size="sm">Salvar</Button>
        </div>
      }
    >
      <div className="px-5 py-4 text-[13px]">Conta do Gmail de vendas</div>
    </Modal>
  ),
  'watch-destination': (
    <WatchDestinationDialog
      subjectName="Pedidos da loja"
      teamId="demo"
      onClose={noop}
      onContinue={noop}
    />
  ),
  'powered-by-instabox': <PoweredByInstaBox onOpen={noop} />,
  'worktree-actions': (
    <WorktreeActions
      record={worktree}
      status={worktreeStatus}
      onClose={noop}
      onAction={asyncNoop}
      onRefresh={asyncNoop}
      onTerminal={asyncNoop}
      onNew={noop}
      onAskBot={noop}
    />
  ),
  'worktree-actions-conflict': (
    <WorktreeActions
      record={worktree}
      status={{
        ...worktreeStatus,
        dirty: true,
        modified: 0,
        untracked: 0,
        operation: 'rebase',
        conflicts: ['src/cardapio/precos.ts', 'src/cardapio/Cardapio.tsx'],
      }}
      onClose={noop}
      onAction={asyncNoop}
      onRefresh={asyncNoop}
      onTerminal={asyncNoop}
      onNew={noop}
      onAskBot={noop}
    />
  ),
  'panel-editor': <PanelEditorModal teamId="demo" panel={null} onCancel={noop} onSave={noop} />,
  'alert-modal': (
    <AlertModal teamId="demo" dashboardId="d1" panel={panel as never} onClose={noop} />
  ),
  'avatar-crop': (
    <AvatarCropDialog kind="photo" file={photo} onSave={() => Promise.resolve()} onClose={noop} />
  ),
}

const name = params.get('d')
const shown = new Map(Object.entries(entries)).get(name ?? '')
const root = document.getElementById('root')

if (!root) throw new Error('Missing preview mount point')
createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <ToastProvider>
      <div className="flex h-screen items-start bg-appBg p-6 text-main">
        {shown ?? (
          <ul className="text-[13px]">
            {Object.keys(entries).map((key) => (
              <li key={key}>
                <a href={`?d=${key}`}>{key}</a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ToastProvider>
  </QueryClientProvider>,
)
