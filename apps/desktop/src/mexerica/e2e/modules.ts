// The app's own instances, for the e2e scenarios that drive them from inside the page.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'

import { api } from '../../api'
import { ExecTerminalView } from '../../components/PodTerminalView'
import { SshTerminalView } from '../../components/SshTerminalView'
import { ThemeContext } from '../../hooks/useTheme'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

const modules = {
  api,
  queryClient,
  queryKeys,
  createElement,
  createRoot,
  ThemeContext,
  SshTerminalView,
  ExecTerminalView,
}

Object.assign(window, { e2eModules: modules })
