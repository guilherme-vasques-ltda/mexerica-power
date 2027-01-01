// A project without a conversation of its own asks about its Wiki in a new job there. Nothing is sent.
import { loadComposerDraft, newChatDraftKey } from '../../../components/agent/panel/composerDrafts'
import { startNextTaskIn } from '../../../lib/taskProjects'
import { projectFolderForTask } from '../../projects/task-folder'
import { askDraftChoice } from '../../prompt-link/draftPromptStore'

import type { ServerProject } from '../../projects/contract'

export async function askInNewJob(
  teamId: string,
  project: Pick<ServerProject, 'id' | 'name' | 'folder'>,
  text: string,
  openChat: (prompt: string, options: { send: false; replace: boolean }) => void,
) {
  const draft = loadComposerDraft(newChatDraftKey(teamId, 'primary'))
  const started = Boolean(draft?.text.trim() || draft?.filePaths.length)
  const choice = text && started ? await askDraftChoice() : 'new'

  if (choice === 'cancel') return
  const path = await projectFolderForTask(teamId, project)

  if (!path) return
  startNextTaskIn(teamId, path, project.name, project.id)
  openChat(text, { send: false, replace: choice === 'replace' })
}
