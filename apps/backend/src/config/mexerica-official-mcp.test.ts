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

test('only the three new services are selected by default; explicit off stays off', () => {
  expect(configured({})).toEqual({
    enabled: true,
    providers: ['conty', 'himetrica', 'dinzo'],
  })
  expect(configured({ MEXERICA_OFFICIAL_MCP: 'false' }).enabled).toBe(false)
})

test('an existing explicit allowlist still needs the administrator to enable it', () => {
  const list = { MEXERICA_OFFICIAL_MCP_PROVIDERS: 'titanos, helium10' }

  expect(configured(list)).toEqual({ enabled: false, providers: ['titanos', 'helium10'] })
  expect(configured({ ...list, MEXERICA_OFFICIAL_MCP: 'true' })).toEqual({
    enabled: true,
    providers: ['titanos', 'helium10'],
  })
})
