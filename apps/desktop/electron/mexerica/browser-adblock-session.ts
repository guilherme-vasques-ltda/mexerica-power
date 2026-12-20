import type { OnBeforeRequestListenerDetails, WebContents } from 'electron'

export type RequestDetails = Pick<
  OnBeforeRequestListenerDetails,
  'url' | 'webContentsId' | 'resourceType'
>
export type RequestCallback = (response: { cancel?: boolean }) => void

export type AdblockSession = {
  webRequest?: {
    onBeforeRequest?: (
      filter: { urls: string[] },
      listener: (details: RequestDetails, callback: RequestCallback) => void,
    ) => void
  }
}

export type AdblockWebContents = Pick<WebContents, 'id'> & {
  session?: AdblockSession
  hostWebContents?: unknown
  getType?: () => string
  getURL?: () => string
  once(event: 'destroyed', listener: () => void): unknown
}
