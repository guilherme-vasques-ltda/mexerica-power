import { useEffect, useState } from 'react'

import { api } from '../../api'

import { readDesktopAboutVersion } from './about'

type AboutVersionState =
  { status: 'loading' } | { status: 'unavailable' } | { status: 'ready'; version: string }

const loading: AboutVersionState = { status: 'loading' }

export function useAboutVersion(): AboutVersionState {
  const [state, setState] = useState<AboutVersionState>(loading)

  useEffect(() => {
    let active = true

    void readDesktopAboutVersion(api.appGetVersion).then((version) => {
      if (active) setState(version ? { status: 'ready', version } : { status: 'unavailable' })
    })

    return () => {
      active = false
    }
  }, [])

  return state
}
