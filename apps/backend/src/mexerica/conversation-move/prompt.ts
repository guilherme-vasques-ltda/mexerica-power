// MEP-1353: what a turn is told about the files its conversation carried from its previous computer.
import type { AgentConversation } from '@/lib/agent/db'

type Moved = Pick<AgentConversation, 'sessionId' | 'mexericaMovedFiles'>

export function movedFilesBlock(conversation: Moved): string {
  const moved = conversation.mexericaMovedFiles

  if (!moved || !/^imported\/[a-zA-Z0-9-]{1,100}$/.test(moved.folder)) return ''

  return `\n\nFiles from this conversation's previous computer are in \`${moved.folder}/\` relative to the workspace (home files under \`home-<n>/\`).`
}
