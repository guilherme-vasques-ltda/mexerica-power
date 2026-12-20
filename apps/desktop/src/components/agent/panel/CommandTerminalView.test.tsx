import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { t } from '../../../i18n'

import { CommandTerminalView } from './CommandTerminalView'

import type { ToolPart } from './parts'

const fixture: ToolPart = {
  type: 'tool',
  toolName: 'local_exec',
  toolCallId: 'fixture',
  state: 'approval-requested',
  input: { command: 'rm ./fixtures/placeholder.txt' },
}

test('shows that the terminal command is waiting, not running, until approval', () => {
  const pending = renderToStaticMarkup(<CommandTerminalView part={fixture} />)
  const running = renderToStaticMarkup(
    <CommandTerminalView part={{ ...fixture, state: 'input-available' }} />,
  )

  expect(pending).toContain(t('Waiting for approval'))
  expect(pending).not.toContain(t('running'))
  expect(running).toContain(t('running'))
})
