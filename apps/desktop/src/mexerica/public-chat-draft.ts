import type { AgentChatDeepLinkPayload } from '../api'
import type { AgentPromptSeed } from '../components/agent/panel/model'

export function publicChatDraft(payload: AgentChatDeepLinkPayload, nonce: number): AgentPromptSeed {
  return {
    text: [
      payload.prompt,
      payload.cwd ? `Working directory: ${payload.cwd}` : '',
      payload.source ? `Source: ${payload.source}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    filePaths: payload.files,
    deferAttachmentPreview: true,
    autoSend: payload.autoSend,
    newChat: true,
    mode: 'text',
    nonce,
  }
}
