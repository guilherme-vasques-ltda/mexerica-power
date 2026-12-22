import { expect, test } from 'bun:test'

const configured = (env: Record<string, string>) => {
  const config = Bun.spawnSync(
    [
      process.execPath,
      '--no-env-file',
      '-e',
      `import { mexericaOfficialMcpConfig } from ${JSON.stringify(
        new URL('./mexerica-official-mcp.ts', import.meta.url).pathname,
      )}; const { enabled, providers } = mexericaOfficialMcpConfig();
       console.log(JSON.stringify({ enabled, providers }))`,
    ],
    { env },
  )

  expect(config.exitCode).toBe(0)

  return JSON.parse(config.stdout.toString())
}

test('sign-in is on by default with no provider named, and false turns it off', () => {
  expect(configured({})).toEqual({ enabled: true, providers: [] })
  expect(configured({ MEXERICA_OFFICIAL_MCP: 'false' })).toEqual({ enabled: false, providers: [] })
  expect(configured({ MEXERICA_OFFICIAL_MCP: 'true' })).toEqual({ enabled: true, providers: [] })
  expect(
    configured({ MEXERICA_OFFICIAL_MCP: 'true', MEXERICA_OFFICIAL_MCP_PROVIDERS: '' }),
  ).toEqual({ enabled: true, providers: [] })
})

test('an existing explicit list is kept, and the switch still turns it off', () => {
  const list = { MEXERICA_OFFICIAL_MCP_PROVIDERS: 'titanos, helium10' }
  const providers = ['titanos', 'helium10']

  expect(configured(list)).toEqual({ enabled: true, providers })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'false' })).toEqual({
    enabled: false,
    providers,
  })
})

test('Rank Agents is on by default and only its own switch turns it off', () => {
  const rankAgents = (env: Record<string, string>) => {
    const script = `import { mexericaOfficialMcpConfig } from ${JSON.stringify(
      new URL('./mexerica-official-mcp.ts', import.meta.url).pathname,
    )}; console.log(mexericaOfficialMcpConfig().rankAgents)`

    return Bun.spawnSync([process.execPath, '--no-env-file', '-e', script], { env })
      .stdout.toString()
      .trim()
  }

  expect(rankAgents({})).toBe('true')
  expect(rankAgents({ MEXERICA_OFFICIAL_MCP_PROVIDERS: 'titanos' })).toBe('true')
  expect(rankAgents({ MEXERICA_RANKAGENTS: 'false' })).toBe('false')
})

test('the three newest providers follow the same switch', () => {
  const list = { MEXERICA_OFFICIAL_MCP_PROVIDERS: 'conty, himetrica, dinzo' }
  const providers = ['conty', 'himetrica', 'dinzo']

  expect(configured(list)).toEqual({ enabled: true, providers })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'false' })).toEqual({
    enabled: false,
    providers,
  })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'true' })).toEqual({
    enabled: true,
    providers,
  })
})
