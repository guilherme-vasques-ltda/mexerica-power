/** The same verified module runs on all six Desktop targets using Electron. */
export const engineProvider = 'mexerica-engine'
export const enginePackage = {
  targets: ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'],
  format: 'esm',
  variant: 'node',
  file: 'core.mjs',
  sha256: '1324c1071c3ab084d4c5dff343fd43f1fdbbf594a70e7d0b02765d056a2cb49d',
  notices: 'THIRD-PARTY-NOTICES.txt',
  rolldown: {
    version: '1.1.8',
    creditsSha256: 'a877291d800ed43692f3f9ae09d8e01cc6f7293ad39d43896059c188ffbb8b7c',
  },
  noticesSha256: 'b778ae88621d24c0fba292b7c46f60259aefc330cbb64085ffc8b37b5ab54f69',
  piLicenseSha256: '4780a6e9d4b2213784027092b8f305d49059728495fab1ddb93f3c6fb8b283c7',
  sources: {
    '@anthropic-ai/sdk': {
      version: '0.129.0',
      sha256: 'dafba131471d2fe98faddbaed7fb8d590efa334dff881fdee6a0d8a6e1e2dfb2',
    },
    '@earendil-works/pi-agent-core': {
      version: '1.10.0',
      sha256: '41225b05f746b11f076c34a356d5ad991f8c0987f0f7a4587f116ebec318f3d2',
    },
    '@earendil-works/pi-ai': {
      version: '1.10.0',
      sha256: 'f420440083d4019e957ebaa8cad67d81873c666232f088b9bc4dd4ae558d7c11',
    },
    '@earendil-works/pi-schema': {
      version: '1.10.0',
      sha256: 'ded7720a2c28e6b51efe9b7533f5edfbdfedb643459b922c3d14fac8c554f9d8',
    },
    '@earendil-works/pi-telemetry': {
      version: '1.10.0',
      sha256: 'f99251ba6fec486209105467907dae43087ee2c7cb368bba4fb911149e0e8aed',
    },
    openai: {
      version: '7.59.0',
      sha256: '7f1deacae8d17efc9c02622b032851c7e28e148b62b1da7747eb8b426ea4dba9',
    },
    'partial-json': {
      version: '0.1.7',
      sha256: '30eafeed6fdc25fb2ca24f34c37796d9f98f0bf5e156452b98a2c356762f6322',
    },
    standardwebhooks: {
      version: '1.4.2',
      sha256: 'a899ecaf8e4a86378b58809dc16883da0315b92cdc0a5de9d2b4122cbb39c058',
    },
  },
} as const

export const engineVersion = enginePackage.sources['@earendil-works/pi-agent-core'].version
