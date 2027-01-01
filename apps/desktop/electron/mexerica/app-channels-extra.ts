// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { showOnScreenChannels } from '../main/mexerica/show-on-screen/bridge.ts'
import { agentExchangeChannels } from './agent-exchanges'
import { agentCredentialChannels } from './agent-credentials/channels'
import { botDataChannels } from './bot-data/channels'
import { pagesChannels } from './pages'
import { checkpointChannels } from './checkpoints/channels'
import { deliverablesExportChannels } from './deliverables-export'
import { equivalentModelChannels } from './equivalent-models'
import { autoCompactionChannels } from './auto-compaction'
import { chatSummaryChannels } from './chat-summary'
import { quickQuestionChannels } from './quick-question'
import { replySuggestionChannels } from './reply-suggestions'
import { responseStyleChannels } from './response-style'
import { botInterviewChannels } from './bot-interview'
import { savedAnswerChannels } from './saved-answers'
import { instructionReviewChannels } from './instruction-review'
import { instructionCompareChannels } from './instruction-compare'
import { instructionVersionsChannels } from './instruction-versions'
import { gmailReviewChannels } from './gmail-reviews'
import { mcpExtrasChannels } from './mcp-extras'
import { mcpIconChannels } from './mcp-icons'
import { memoryCenterChannels } from './memory-center'
import { memoryMethodChannels } from './memory-methods'
import { metaPdfChannels } from './meta-pdf-channels.ts'
import { botInitiativeChannels } from './bot-initiative'
import { noticeSilenceChannels } from './notice-silence'
import { returnReminderChannels } from './return-reminder/channels'
import { pluginComponentChannels } from './plugin-components-electron'
import { pluginChannels } from './plugins'
import { privateRoomChannels } from './private-room-channels'
import { responsesAttachmentChannels } from './responses-attachment-channels'
import { terminalBrowserChannels } from './terminal-browser-channels'
import { vaultEntryChannels } from './vault-entries/channels'
import { vaultFileChannels } from './vault-entries/file-channels'
import { vaultPasswordChannels } from './vault-password/channels'
import { vaultRestartChannels } from './vault-restart'
import { vaultTotpChannels } from './vault-totp/channels'
import { vaultTrustChannels } from './vault-trust-channels'
import { connectedAppsChannels } from './connected-apps'
import { mcpCallAuditChannels } from './mcp-call-audit'
import { publicBotsChannels } from './public-bots'
import { markUnreadChannels } from './mark-unread'
import { compactChannels } from './compact'
import { rewindChannels } from './rewind'
import { searchChannels } from './search'
import { selectedVideoHistoryChannels } from './video-attachments/history'

/** App-level IPC channels loaded when one of them is first called. */
export const mexericaExtraAppChannels = {
  ...agentCredentialChannels,
  ...equivalentModelChannels,
  ...autoCompactionChannels,
  ...chatSummaryChannels,
  ...quickQuestionChannels,
  ...replySuggestionChannels,
  ...responseStyleChannels,
  ...agentExchangeChannels,
  ...instructionReviewChannels,
  ...botInterviewChannels,
  ...savedAnswerChannels,
  ...instructionCompareChannels,
  ...instructionVersionsChannels,
  ...memoryCenterChannels,
  ...memoryMethodChannels,
  ...showOnScreenChannels,
  ...pagesChannels,
  ...botDataChannels,
  ...pluginChannels,
  ...mcpIconChannels,
  ...deliverablesExportChannels,
  ...botInitiativeChannels,
  ...noticeSilenceChannels,
  ...searchChannels,
  ...mcpCallAuditChannels,
  ...publicBotsChannels,
  ...connectedAppsChannels,
  ...compactChannels,
  ...rewindChannels,
  ...markUnreadChannels,
  ...privateRoomChannels,
  ...vaultEntryChannels(),
  ...vaultRestartChannels(),
  ...vaultPasswordChannels(),
  ...vaultFileChannels(),
  ...vaultTotpChannels(),
  ...vaultTrustChannels,
  ...pluginComponentChannels,
  ...terminalBrowserChannels,
  ...gmailReviewChannels,
  ...mcpExtrasChannels,
  ...checkpointChannels,
  ...responsesAttachmentChannels,
  ...selectedVideoHistoryChannels,
  ...metaPdfChannels,
  ...returnReminderChannels,
}
