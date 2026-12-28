import { describe, expect, test } from 'bun:test'

import { connectorOf, nativeToolConnector, originOf } from './classify'

describe('which connector a call used', () => {
  test('the same service under two names is one connector', () => {
    expect(['googledrive', 'google-drive', 'GOOGLEDRIVE'].map(connectorOf)).toEqual([
      'google-drive',
      'google-drive',
      'google-drive',
    ])
    expect(connectorOf('hubspot')).toBe('hubspot')
  })

  test('a connector someone named is only custom; anything unreadable is unknown', () => {
    expect(connectorOf('custom_acme_internal')).toBe('custom')
    for (const value of ['https://mcp.acme.test/x', 'ana@acme.test', 'Acme Ltda', '', null, 7])
      expect(connectorOf(value)).toBe('unknown')
  })

  test('an origin off the list is unknown, never guessed', () => {
    expect(['plugins', 'native', 'mcp'].map(originOf)).toEqual(['plugins', 'native', 'mcp'])
    for (const value of ['composio', 'Native', undefined, 1])
      expect(originOf(value)).toBe('unknown')
  })

  test('our tools name their connector; listing connections and other tools do not count', () => {
    expect(nativeToolConnector('linear_create_issue')).toBe('linear')
    expect(nativeToolConnector('todoist_create_task')).toBe('todoist')
    expect(nativeToolConnector('calendar_events')).toBe('google-calendar')
    for (const tool of ['linear_accounts', 'calendar_sources', 'slack_list_destinations'])
      expect(nativeToolConnector(tool)).toBeNull()
    for (const tool of ['save_memory', 'request_user_decision', 'linearize_x'])
      expect(nativeToolConnector(tool)).toBeNull()
  })
})
