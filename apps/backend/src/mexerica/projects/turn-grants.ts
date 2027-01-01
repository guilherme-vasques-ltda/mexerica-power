// What a message may use of its project on its person's own computer. The app there takes each of them
// out of the prompt: neither reaches the Agent's program as it was sent.
import type { ProjectFolderGrant } from './agent-folder'
import type { ProjectMemoryGrant } from '@/lib/claude-code-preview/private-task'

export type TurnGrants = { projectMemory?: ProjectMemoryGrant; projectFolder?: ProjectFolderGrant }

export const turnGrantsMeta = ({ projectMemory, projectFolder }: TurnGrants) => ({
  ...(projectMemory ? { 'ai.mexerica/projectMemory': projectMemory } : {}),
  ...(projectFolder ? { 'ai.mexerica/projectFolder': projectFolder } : {}),
})
