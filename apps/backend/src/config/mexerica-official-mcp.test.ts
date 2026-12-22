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

test('sign-in stays off by default and enabling it with no provider selects none', () => {
  expect(configured({})).toEqual({ enabled: false, providers: [] })
  expect(configured({ MEXERICA_OFFICIAL_MCP: 'true' })).toEqual({ enabled: true, providers: [] })
  expect(
    configured({ MEXERICA_OFFICIAL_MCP: 'true', MEXERICA_OFFICIAL_MCP_PROVIDERS: '' }),
  ).toEqual({ enabled: true, providers: [] })
})

test('an existing explicit allowlist still needs the administrator to enable it', () => {
  const list = { MEXERICA_OFFICIAL_MCP_PROVIDERS: 'titanos, helium10' }

  expect(configured(list)).toEqual({ enabled: false, providers: ['titanos', 'helium10'] })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'true' })).toEqual({
    enabled: true,
    providers: ['titanos', 'helium10'],
  })
})

test.each([
  ['rankAgents', 'MEXERICA_RANKAGENTS'],
  ['bling', 'MEXERICA_BLING'],
])('%s is on by default and only its own switch turns it off', (key, name) => {
  const read = (env: Record<string, string>) => {
    const script = `import { mexericaOfficialMcpConfig } from ${JSON.stringify(
      new URL('./mexerica-official-mcp.ts', import.meta.url).pathname,
    )}; console.log(mexericaOfficialMcpConfig()[${JSON.stringify(key)}])`

    return Bun.spawnSync([process.execPath, '--no-env-file', '-e', script], { env })
      .stdout.toString()
      .trim()
  }

  expect(read({})).toBe('true')
  expect(read({ MEXERICA_OFFICIAL_MCP_PROVIDERS: 'titanos' })).toBe('true')
  expect(read({ [name]: 'false' })).toBe('false')
})

test('the three new providers need the same explicit opt-in', () => {
  const list = { MEXERICA_OFFICIAL_MCP_PROVIDERS: 'conty, himetrica, dinzo' }
  const providers = ['conty', 'himetrica', 'dinzo']

  expect(configured(list)).toEqual({ enabled: false, providers })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'false' })).toEqual({
    enabled: false,
    providers,
  })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'true' })).toEqual({
    enabled: true,
    providers,
  })
})
