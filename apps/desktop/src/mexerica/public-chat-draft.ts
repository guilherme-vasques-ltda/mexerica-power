// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n/index.ts'

import { promptLinkPayload } from './prompt-link/preference.ts'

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
      effective.title ? `${t('Title')}: ${effective.title}` : '',
      effective.prompt,
      effective.repo ? `${t('Repository')}: ${effective.repo}` : '',
      effective.pr ? t('Pull request {name}', { name: `#${String(effective.pr)}` }) : '',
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
