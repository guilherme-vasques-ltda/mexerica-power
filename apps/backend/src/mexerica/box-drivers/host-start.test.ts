import { describe, expect, test } from 'bun:test'

import { hostStartFor } from './host-start'

describe('host start', () => {
  test('a Linux machine starts the host as the Box does, with the given environment', () => {
    const start = hostStartFor({ macos: false }, { NUPHOS_API_URL: 'https://backend.example.test' })

    expect(start.command).toContain('systemctl --user start nuphos-agent')
    expect(start.envs).toEqual({ NUPHOS_API_URL: 'https://backend.example.test' })
  })

  test('a Mac starts the agent its launch agent runs, never through systemd', () => {
    const start = hostStartFor({ macos: true }, {})

    expect(start.command).toContain('launchctl kickstart')
    expect(start.command).toContain('computer.mexerica.agent')
    expect(start.command).not.toContain('systemctl')
  })
})
