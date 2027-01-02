import { refreshWorktrees, workspaceRequest } from '../project-workspaces/projectWorkspaceClient.ts'

import type { PreparedWorkspace } from '../project-workspaces/prepare-turn.ts'

export type PlanWorkspace = PreparedWorkspace & { planFirst: { source: string } }
export type PlanCopyRefusal = 'no-project' | 'not-authorized' | 'no-git' | 'no-copy'

/** The copy a plan is made in, or why there is none, and then the request does not start. */
export async function preparePlanCopy(
  teamId: string,
  folder: string | null | undefined,
  runtimeId: string,
  sessionId: string,
): Promise<PlanWorkspace | PlanCopyRefusal> {
  if (!folder) return 'no-project'
  try {
    const project =
      (await workspaceRequest('project-workspaces:project', teamId, { path: folder })) ??
      (await workspaceRequest('project-workspaces:authorize', teamId, { path: folder }))

    if (!project) return 'not-authorized'
    if (!project.baseBranch) return 'no-git'
    const copy = await workspaceRequest('project-workspaces:create', teamId, {
      projectId: project.id,
      sessionId,
      runtimeId,
      branchSlug: 'plan',
      snapshot: true,
    })

    void refreshWorktrees(teamId).catch(() => {})

    return { sessionId, workspacePath: copy.workspacePath, planFirst: { source: project.path } }
  } catch {
    return 'no-copy'
  }
}

/** The approved work runs in the project itself, so its copy goes first. */
export async function finishPlanCopy(teamId: string, sessionId: string) {
  await workspaceRequest('project-workspaces:plan-done', teamId, { sessionId }).catch(() => false)
  void refreshWorktrees(teamId).catch(() => {})
}
