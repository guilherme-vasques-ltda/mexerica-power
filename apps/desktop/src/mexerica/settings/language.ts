// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { locale, setLocale, t } from '../../i18n'

import type { Locale } from '../../i18n'
import type { UserInfo } from '../../types'

const NOTICE = 'mexerica.language.local-only'

function accountLanguage(code: Locale): string {
  if (code === 'zh-CN') return 'zh-Hans'
  if (code === 'zh-TW') return 'zh-Hant'

  return code
}

export async function changeLanguage(
  code: Locale,
  user?: UserInfo,
  onSaved?: (user: UserInfo) => void,
) {
  if (user) {
    try {
      const saved = await api.authUpdateProfile({ language: accountLanguage(code) })

      onSaved?.(saved)
    } catch {
      // Older servers need the full profile. Never write a cached copy over
      // edits made elsewhere. The language switch reloads this window.
      try {
        sessionStorage.setItem(NOTICE, code)
      } catch {
        toast.info(t('Language changed only on this computer.'))
      }
    }
  }
  setLocale(code)
}

export function showLocalLanguageNotice() {
  try {
    const code = sessionStorage.getItem(NOTICE)

    sessionStorage.removeItem(NOTICE)
    if (code === locale) toast.info(t('Language changed only on this computer.'))
  } catch {
    // Session storage can be unavailable.
  }
}
