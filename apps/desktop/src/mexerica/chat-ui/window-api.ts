import type {
  ChatPreviewSettings,
  LinkPreviewAnswer,
  MapPinRequest,
  StaticMapAnswer,
} from '../../../shared/mexerica/chat-previews.ts'

/** Link previews (MEP-1100) and maps (MEP-1101) in chat, in the Desktop window API. */
export type ChatPreviewsWindowApi = {
  mexericaChatLinkPreview(teamId: string, url: string): Promise<LinkPreviewAnswer | null>
  mexericaChatMap(
    teamId: string,
    pins: MapPinRequest[],
    zoom?: number,
  ): Promise<StaticMapAnswer | null>
  mexericaChatPreviewSettings(teamId: string): Promise<ChatPreviewSettings | null>
  mexericaChatSavePreviewSettings(
    teamId: string,
    settings: Partial<ChatPreviewSettings>,
  ): Promise<ChatPreviewSettings>
}
