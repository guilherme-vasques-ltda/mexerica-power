// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { promptLinkPayload } from './prompt-link/preference'

import type { AgentChatDeepLinkPayload } from '../api'
import type { AgentPromptSeed } from '../components/agent/panel/model'

export function publicChatDraft(
  payload: AgentChatDeepLinkPayload,
  nonce: number,
  options?: { replace?: boolean },
): AgentPromptSeed {
  const effective = promptLinkPayload(payload)

  return {
    text: [
      effective.title ? `Title: ${effective.title}` : '',
      effective.prompt,
      effective.repo ? `Repository: ${effective.repo}` : '',
      effective.pr ? `Pull request: #${String(effective.pr)}` : '',
      effective.cwd ? `Working directory: ${effective.cwd}` : '',
      effective.source ? `Source: ${effective.source}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    filePaths: effective.files,
    deferAttachmentPreview: true,
    autoSend: false,
    newChat: true,
    ...(options?.replace ? { replace: true } : {}),
    mode: 'text',
    nonce,
  }
}
