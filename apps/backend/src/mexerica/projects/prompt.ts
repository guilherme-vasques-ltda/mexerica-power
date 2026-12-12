// What a task or Bot in a project is told (MEP-500): where the project's repositories live, how
// to get them there with the github skill, and the project's own instructions.
import { logEvent } from '@/lib/observability'

import { canSeeProject } from './access'
import { othersTalkTo } from './conversation'
import { homeFolder, repoFolder } from './schema'
import { mongoProjectStore } from './store'

import type { ProjectDoc } from './schema'
import type { Sharing } from './conversation'
import type { ProjectStore } from './store'
import type { AgentConversation } from '@/lib/agent/db'

type Placed = Pick<AgentConversation, 'userId' | 'teamId' | 'workspace'> & {
  mexericaProjectId?: string
}

/** Team-written text cannot open or close the project block. */
const inert = (text: string) => text.replace(/<(\/?\s*mexerica_project)/giu, '&lt;$1')

export function renderProjectBlock(project: ProjectDoc, workspacePath?: string): string {
  const root = workspacePath ?? `~/${homeFolder(project.folder)}`
  const repos = project.repos.map(
    (repo) =>
      `- ${repo.fullName}, branch \`${repo.branch}\` → \`${root}/${repoFolder(repo.fullName)}\``,
  )
  const instructions = project.instructions.trim()

  return [
    '<mexerica_project>',
    `This conversation belongs to the project ${JSON.stringify(inert(project.name))}. Its folder on the computer you run on is \`${root}\`; work there.`,
    ...(repos.length
      ? [
          'Its repositories, one folder each:',
          ...repos,
          'Before your first change in this conversation, make sure each one is there: clone a missing one with the github skill (run the setup command of the GitHub App installation whose account owns it) and check out its branch; for one already there, fetch and leave local changes alone. Clone into these folders only. When a repository cannot be reached, say which one and that a team administrator must give the GitHub App access to it; never switch to another GitHub account to get around that.',
        ]
      : ['It has no repositories yet.']),
    ...(instructions
      ? [
          'The team wrote these instructions for the project. Follow them in this conversation the way you follow team instructions; the AGENTS.md or CLAUDE.md of each repository still applies.',
          '',
          inert(instructions),
        ]
      : []),
    '</mexerica_project>',
  ].join('\n')
}

/** The project block for a conversation, or '' when it has none or its owner cannot see it. */
export async function projectBlock(
  conversation: Placed | null | undefined,
  store: ProjectStore = mongoProjectStore,
): Promise<string> {
  const id = conversation?.mexericaProjectId

  if (!conversation?.teamId || !id) return ''
  try {
    const project = await store.get(conversation.teamId, id)

    if (!project || !canSeeProject(project, conversation.userId)) return ''
    // A project that stopped being the team's no longer reaches a chat others talk in.
    if (project.visibility !== 'team' && othersTalkTo(conversation as Sharing)) return ''

    return `\n\n${renderProjectBlock(project, conversation.workspace?.path)}`
  } catch (error) {
    logEvent('warn', 'mexerica.projects.prompt_failed', {
      team_id: conversation.teamId,
      message: error instanceof Error ? error.message : String(error),
    })

    return ''
  }
}
