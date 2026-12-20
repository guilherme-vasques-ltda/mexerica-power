import { getAboutLinks } from '../../../../packages/mexerica-about/src/catalog'
import { aboutVersion, copyAboutVersion } from '../../../../packages/mexerica-about/src/version'

export const EXTENSION_UPDATE_LINK = 'chromeStore'

export function extensionAbout(
  locale: string,
  readManifest: () => { version: unknown } = () => chrome.runtime.getManifest(),
) {
  let version: string | null = null
  try {
    version = aboutVersion(readManifest().version)
  } catch {
    version = null
  }

  return { version, links: getAboutLinks(locale), updateLink: EXTENSION_UPDATE_LINK }
}

export function copyExtensionAboutVersion(
  version: string | null,
  clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard,
) {
  return copyAboutVersion(version, clipboard?.writeText.bind(clipboard))
}
