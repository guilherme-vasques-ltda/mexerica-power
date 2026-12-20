import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { CardConversationContext } from './connectCardContext'
import { ToolPartView } from './ToolPartView'

const diagnostic = {
  version: 1,
  provider: 'mcp',
  connectionId: 'a'.repeat(24),
  appName: 'Example Tools',
  category: 'unreachable',
  httpStatus: 503,
  userMessage: 'private-marker',
  retryable: true,
  reconnectable: true,
  probeAt: '2026-12-14T12:00:00.000Z',
}

test('shows the safe cause and retest in the conversation without exposing provider output', () => {
  const markup = renderToStaticMarkup(
    <CardConversationContext.Provider
      value={{ teamId: 'team', sessionId: 'conversation', isTeamAdmin: true }}
    >
      <ToolPartView
        now={0}
        initiallyOpen
        part={{
          type: 'tool',
          toolCallId: 'call',
          toolName: 'check_mcp_connection',
          state: 'output-available',
          input: { query: 'private-marker' },
          output: { status: 'unavailable', connectorDiagnostic: diagnostic },
        }}
      />
    </CardConversationContext.Provider>,
  )

  expect(markup).toContain('Example Tools')
  expect(markup).toContain('HTTP 503')
  expect(markup).toContain('Details')
  expect(markup).toContain('Try again')
  expect(markup).not.toContain('Reconnect')
  expect(markup).not.toContain('private-marker')
})

test('prefers a sanitized catalog diagnosis to the command source or its raw failure', () => {
  const markup = renderToStaticMarkup(
    <ToolPartView
      now={0}
      initiallyOpen
      part={{
        type: 'tool',
        toolCallId: 'catalog',
        toolName: 'bash',
        state: 'output-error',
        input: { command: 'bash skills/composio-catalog/scripts/catalog.sh team execute ...' },
        errorText: JSON.stringify({
          error: {
            message: 'private-marker',
            details: {
              connectorDiagnostic: {
                ...diagnostic,
                provider: 'mexerica_plugins',
                category: 'outcome_unknown',
              },
            },
          },
        }),
      }}
    />,
  )

  expect(markup).toContain('Outcome unknown')
  expect(markup).not.toContain('private-marker')
  expect(markup).not.toContain('catalog.sh')
})

test('renders the MCP tool error envelope even when the runtime used its human-readable tool title', () => {
  const markup = renderToStaticMarkup(
    <ToolPartView
      now={0}
      initiallyOpen
      part={{
        type: 'tool',
        toolCallId: 'remote-call',
        toolName: 'example-tools: sample_operation',
        state: 'output-error',
        input: { private: 'fictional-private-marker' },
        errorText: JSON.stringify({
          result: {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify({ connectorDiagnostic: diagnostic }),
              },
            ],
          },
        }),
      }}
    />,
  )

  expect(markup).toContain('Example Tools')
  expect(markup).toContain('HTTP 503')
  expect(markup).not.toContain('fictional-private-marker')
  expect(markup).not.toContain('sample_operation')
})
