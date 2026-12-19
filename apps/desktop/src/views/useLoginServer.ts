// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { setAvatarApiOrigin } from '../lib/avatarUrl'

const DEFAULT_API_URL = 'https://api.mexerica.app'

export const EXAMPLE_API_URL = 'https://mexerica.example.com'

function isHttpUrl(raw: string) {
  try {
    return ['http:', 'https:'].includes(new URL(raw.trim()).protocol)
  } catch {
    return false
  }
}

export type LoginServerState = {
  current: string | null
  custom: boolean
  editing: boolean
  value: string
  setValue: (next: string) => void
  openEditor: () => void
  closeEditor: () => void
  save: (url: string | null) => Promise<void>
}

export function useLoginServer(onChange: () => void): LoginServerState {
  const [current, setCurrent] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')

  useEffect(() => {
    void api.atlasGetApiUrl().then(setCurrent)
  }, [])

  const custom = Boolean(current && current !== DEFAULT_API_URL)

  function openEditor() {
    setValue(custom && current ? current : '')
    setEditing(true)
  }

  async function save(url: string | null) {
    if (url !== null && !isHttpUrl(url)) {
      toast.error(
        t('Invalid API endpoint'),
        t('Enter a full URL, e.g. {url}', { url: EXAMPLE_API_URL }),
      )

      return
    }
    const next = await api.appSetApiEndpoint(url)

    setAvatarApiOrigin(next)
    setCurrent(next)
    setEditing(false)
    onChange()
  }

  return {
    current,
    custom,
    editing,
    value,
    setValue,
    openEditor,
    closeEditor: () => setEditing(false),
    save,
  }
}
