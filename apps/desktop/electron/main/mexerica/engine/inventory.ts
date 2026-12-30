/** The same verified module runs on all six Desktop targets using Electron. */
export const engineProvider = 'mexerica-engine'
export const enginePackage = {
  targets: ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'],
  format: 'esm',
  variant: 'node',
  file: 'core.mjs',
  sha256: '11121ec3894d9d5d8c5f8ffd0669392de9b9efa92c80384a9dba9c687f21819a',
  notices: 'THIRD-PARTY-NOTICES.txt',
  rolldown: {
    version: '1.1.8',
    creditsSha256: 'a877291d800ed43692f3f9ae09d8e01cc6f7293ad39d43896059c188ffbb8b7c',
  },
  noticesSha256: '9a0e8d6a0338b86de726e83dc22aebcfe2570297d1db44ca0d0345e6290a9e7e',
  piLicenseSha256: '4780a6e9d4b2213784027092b8f305d49059728495fab1ddb93f3c6fb8b283c7',
  sources: {
    '@anthropic-ai/sdk': {
      version: '0.129.0',
      sha256: 'dafba131471d2fe98faddbaed7fb8d590efa334dff881fdee6a0d8a6e1e2dfb2',
    },
    '@earendil-works/pi-agent-core': {
      version: '1.12.0',
      sha256: 'a97d3544dd1d1880bb2c6a0e6e0947100df7d63bbc51bf0dfc839eb8c47bb857',
    },
    '@earendil-works/pi-ai': {
      version: '1.12.0',
      sha256: 'dea811d675a96b72d70f757edd5ce9fdd57c314b7faa202ac570d26453289c03',
    },
    '@earendil-works/pi-schema': {
      version: '1.12.0',
      sha256: '8767b272795577c01b074b0d417812e40f48c2ae288ac7a11e56a8243be9a767',
    },
    '@earendil-works/pi-telemetry': {
      version: '1.12.0',
      sha256: '233b38d5b37d6051982c2dae516dad8b42d629e62d768324e1dbee1d5fa91e45b',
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
