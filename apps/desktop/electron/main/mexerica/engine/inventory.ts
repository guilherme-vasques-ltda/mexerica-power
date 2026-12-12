/** The same verified module runs on both Mac architectures using Electron. */
export const engineProvider = 'mexerica-engine'
export const enginePackage = {
  targets: ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'],
  packaged: ['darwin-arm64', 'darwin-x64'],
  format: 'esm',
  variant: 'node',
  file: 'core.mjs',
  sha256: 'c1163e5f98e7ba724a7a842c61e696b17694129e3439a6cd90f6e55bfe35ae15',
  notices: 'THIRD-PARTY-NOTICES.txt',
  noticesSha256: 'aa803d96fddee2112c009b0a090f8585e4a29af3bf6268226b49ddcd4f840591',
  piLicenseSha256: '4780a6e9d4b2213784027092b8f305d49059728495fab1ddb93f3c6fb8b283c7',
  sources: {
    '@anthropic-ai/sdk': {
      version: '0.129.0',
      sha256: 'dafba131471d2fe98faddbaed7fb8d590efa334dff881fdee6a0d8a6e1e2dfb2',
    },
    '@earendil-works/pi-agent-core': {
      version: '1.8.0',
      sha256: 'ad02103f436a48f718395352907a3512e95b74127d07d6b672d9912d9b65ed2c',
    },
    '@earendil-works/pi-ai': {
      version: '1.8.0',
      sha256: '5f8b002ff0e38fd7b6d4637c4bc0660ba5d0b833502013263827fd9f408ebcbc',
    },
    '@earendil-works/pi-schema': {
      version: '1.8.0',
      sha256: '363b10b5a2214f5714991e73970ad524417f330a979597f87b87500acf914807',
    },
    '@earendil-works/pi-telemetry': {
      version: '1.8.0',
      sha256: 'f92256a79eb918b1af2d5bfc5f95c3f3202306f1cf92367305a0e8a410f2a62e',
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
