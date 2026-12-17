import { readerPackage } from './reader-inventory.ts'

export const terminalPackage = {
  format: 'esm',
  variant: 'node',
  file: 'terminal-worker.mjs',
  sha256: 'a1508588ecb23c4421aad0c485da336b64a2ff094618ff6976f1263cc1ea4359',
  notices: 'TERMINAL-THIRD-PARTY-NOTICES.txt',
  noticesSha256: '49108f5b5271721f52763c5bdca3774211293ecee65231884a5d13e52ae51586',
  piVersion: readerPackage.piVersion,
  piLicenseSha256: readerPackage.piLicenseSha256,
  rolldown: readerPackage.rolldown,
  sources: {
    '@earendil-works/pi-coding-agent': {
      version: readerPackage.piVersion,
      sha256: readerPackage.sources['@earendil-works/pi-coding-agent'].sha256,
      files: [
        'package.json',
        'dist/core/tools/bash.js',
        'dist/core/tools/output-accumulator.js',
        'dist/core/tools/powershell.js',
        'dist/core/tools/tool-definition-wrapper.js',
        'dist/core/tools/truncate.js',
      ],
    },
    typebox: readerPackage.sources.typebox,
  },
} as const
