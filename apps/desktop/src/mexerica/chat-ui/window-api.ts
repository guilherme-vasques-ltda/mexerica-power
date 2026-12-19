import type {
  ChatPreviewSettings,
  LinkPreviewAnswer,
} from '../../../shared/mexerica/chat-previews.ts'

/** Link previews in chat (MEP-1100), in the Desktop window API. */
export type ChatPreviewsWindowApi = {
  mexericaChatLinkPreview(teamId: string, url: string): Promise<LinkPreviewAnswer | null>
  mexericaChatPreviewSettings(teamId: string): Promise<ChatPreviewSettings | null>
  mexericaChatSavePreviewSettings(
    teamId: string,
    settings: ChatPreviewSettings,
  ): Promise<ChatPreviewSettings>
}
