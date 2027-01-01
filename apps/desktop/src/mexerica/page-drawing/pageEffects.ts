import { api } from '../../api'
import { EXIT_COMMENT_MODE_SCRIPT } from '../../lib/browserAnnotate'

import type { WebviewTag } from 'electron'

/** A closing tab has already detached its page, and a detached webview throws on the spot. */
export function exitCommentMode(view: WebviewTag | null) {
  try {
    void view?.executeJavaScript(EXIT_COMMENT_MODE_SCRIPT).catch(() => {})
  } catch {
    // The page is gone, and comment mode with it.
  }
}

export function savePicture(bytes: ArrayBuffer, name: string) {
  return api.savePastedAttachments({ files: [{ name, type: 'image/png', bytes }] })
}
