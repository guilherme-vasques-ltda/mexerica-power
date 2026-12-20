import { getAboutLinks } from '../../../../../packages/mexerica-about/src/catalog.ts'
import {
  aboutVersion,
  copyAboutVersion,
  runAboutAction,
} from '../../../../../packages/mexerica-about/src/version.ts'

import type { AboutLinkId } from '../../../../../packages/mexerica-about/src/catalog.ts'
import type { AboutActionResult } from '../../../../../packages/mexerica-about/src/version.ts'

export { getAboutLinks }

export const ABOUT_UPDATES_SECTION = 'device.updates'

export function copyDesktopAboutVersion(
  version: string | null,
  clipboard: Pick<Clipboard, 'writeText'> = navigator.clipboard,
): Promise<AboutActionResult> {
  return copyAboutVersion(version, (value) => clipboard.writeText(value))
}

export async function readDesktopAboutVersion(read: () => Promise<string>): Promise<string | null> {
  try {
    return aboutVersion(await read())
  } catch {
    return null
  }
}

export function openDesktopAboutLink(
  locale: string,
  id: AboutLinkId,
  openExternal: (url: string) => Promise<void>,
): Promise<AboutActionResult> {
  const link = getAboutLinks(locale).find((item) => item.id === id)

  return runAboutAction(link?.href, openExternal)
}
