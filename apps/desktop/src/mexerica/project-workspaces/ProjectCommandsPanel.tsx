// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useState } from 'react'

import { t } from '../../i18n/index.ts'

import { CommandOutput } from './CommandOutput.tsx'
import { ProjectCommandEditor } from './ProjectCommandEditor.tsx'
import { useWorkspacePolling } from './useProjectWorkspaces.ts'
import { workspaceRequest } from './projectWorkspaceClient.ts'

import type { CommandContext, CommandState, WorkspaceRequests } from './contract.ts'

function label(state: CommandState) {
  switch (state) {
    case 'starting':
      return t('Starting')
    case 'running':
      return t('Running')
    case 'stopping':
      return t('Stopping')
    case 'restarting':
      return t('Restarting')
    case 'exited':
      return t('Exited')
    case 'failed':
      return t('Failed')
    case 'circuit-open':
      return t('Automatic restarts suspended')
    case 'stopped':
      return t('Stopped')
  }
}

export function ProjectCommandsPanel({
  teamId,
  context,
  visible,
}: {
  teamId: string
  context: CommandContext
  visible: boolean
}) {
  const { projectId, workspaceId } = context
  const [clock, setClock] = useState(Date.now)
  const [data, setData] = useState<WorkspaceRequests['project-commands:list']['result']>()
  const [editing, setEditing] = useState<string | null>(null)
  const [output, setOutput] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [readError, setReadError] = useState(false)
  const [actionError, setActionError] = useState(false)
  const refresh = useCallback(async () => {
    try {
      const next = await workspaceRequest('project-commands:list', teamId, {
        projectId,
        workspaceId,
      })

      setData(next)
      setClock(Date.now())
      setReadError(false)
    } catch {
      setReadError(true)
    }
  }, [teamId, projectId, workspaceId])

  useWorkspacePolling(refresh, 1500, visible, teamId)

  async function action(kind: 'start' | 'stop' | 'restart' | 'delete' | 'revoke', id: string) {
    setBusy(id)
    setActionError(false)
    try {
      if (kind === 'revoke') await workspaceRequest('project-commands:revoke', teamId, context)
      else await workspaceRequest(`project-commands:${kind}`, teamId, { ...context, id })
      await refresh()
    } catch {
      setActionError(true)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section
      aria-label={t('Project commands')}
      className="min-w-0 flex-1 overflow-auto p-4 text-main"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t('Project commands')}</h2>
        <button
          type="button"
          className="rounded border border-line-control px-2 py-1 text-xs hover:bg-state-hover"
          disabled={!data || readError}
          onClick={() => setEditing('new')}
        >
          {t('New project command')}
        </button>
      </div>
      {data && !readError && (
        <button
          type="button"
          className="mt-1 rounded px-2 py-1 text-xs text-secondary hover:bg-state-hover"
          onClick={() => void action('revoke', 'project')}
          disabled={busy !== null}
        >
          {t('Revoke project authorization')}
        </button>
      )}
      {data && <p className="mt-1 break-all font-mono text-xs text-secondary">{data.cwd}</p>}
      {readError && (
        <p role="alert" className="mt-3 text-sm">
          {t('Project command workspace is unavailable.')}
        </p>
      )}
      {actionError && (
        <p role="alert" className="mt-3 text-sm">
          {t('Could not update project command.')}
        </p>
      )}
      {data && !readError && (
        <div className="mt-3 flex flex-col gap-3">
          {editing === 'new' && (
            <ProjectCommandEditor
              root={data.cwd}
              onCancel={() => setEditing(null)}
              onSave={async (draft) => {
                const saved = await workspaceRequest('project-commands:save', teamId, {
                  ...context,
                  draft,
                })

                if (saved) {
                  setEditing(null)
                  await refresh()
                }

                return saved
              }}
            />
          )}
          {data.commands.map((command) => {
            const { id, run } = command
            const active = ['starting', 'running', 'restarting', 'stopping'].includes(run.state)
            const blocked = run.state === 'circuit-open'

            return (
              <article
                key={id}
                className="min-w-0 rounded-lg border border-line-control p-3 text-sm"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-medium">{command.name}</h3>
                  <span className="text-xs text-secondary">{label(run.state)}</span>
                </div>
                <div className="break-all font-mono text-xs text-secondary">
                  {command.cwd === '.' ? data.cwd : `${data.cwd}/${command.cwd}`}
                </div>
                {run.startedAt && active && (
                  <span className="text-xs text-secondary">
                    {t('Running for {seconds}s', {
                      seconds: Math.max(0, Math.floor((clock - run.startedAt) / 1000)),
                    })}
                  </span>
                )}
                {run.code != null && (
                  <span className="text-xs text-secondary">
                    {t('Last exit code {code}', { code: run.code })}
                  </span>
                )}
                {run.retryAt && (
                  <p className="text-xs text-secondary">
                    {t('Restart {count} in {seconds}s', {
                      count: run.restarts + 1,
                      seconds: Math.max(0, Math.ceil((run.retryAt - clock) / 1000)),
                    })}
                  </p>
                )}
                {blocked && (
                  <p role="status" className="mt-2 rounded bg-state-hover p-2 text-xs">
                    {t(
                      'This command reached 3 automatic restarts in 60 seconds. Restart it manually to try again.',
                    )}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-1 text-xs [&>button]:rounded [&>button]:px-2 [&>button]:py-1 [&>button:hover]:bg-state-hover [&>button:disabled]:opacity-40">
                  {active ? (
                    <button
                      type="button"
                      onClick={() => void action('stop', id)}
                      disabled={busy === id}
                    >
                      {t('Stop')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void action('start', id)}
                      disabled={busy === id || blocked}
                    >
                      {t('Start')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void action('restart', id)}
                    disabled={busy === id}
                  >
                    {t('Restart manually')}
                  </button>
                  <button type="button" onClick={() => setEditing(editing === id ? null : id)}>
                    {t('Edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void action('delete', id)}
                    disabled={busy === id}
                  >
                    {t('Delete')}
                  </button>
                  <button
                    type="button"
                    aria-expanded={output === id}
                    onClick={() => setOutput(output === id ? null : id)}
                  >
                    {t('View output')}
                  </button>
                </div>
                {editing === id && (
                  <ProjectCommandEditor
                    key={id}
                    command={command}
                    root={data.cwd}
                    onCancel={() => setEditing(null)}
                    onSave={async (draft) => {
                      const saved = await workspaceRequest('project-commands:save', teamId, {
                        ...context,
                        id,
                        draft,
                      })

                      if (saved) {
                        setEditing(null)
                        await refresh()
                      }

                      return saved
                    }}
                  />
                )}
                {output === id && (
                  <CommandOutput
                    key={id}
                    teamId={teamId}
                    context={context}
                    id={id}
                    visible={visible}
                  />
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
