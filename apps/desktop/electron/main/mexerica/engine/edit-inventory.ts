import { readerPackage } from './reader-inventory.ts'

export const editPackage = {
  format: 'esm',
  variant: 'node',
  file: 'edit-worker.mjs',
  sha256: '8f8a59f8faac103547c90aa6fb2cd2fe8da14930de10440ba52f6380f57d42eb',
  notices: 'EDIT-THIRD-PARTY-NOTICES.txt',
  noticesSha256: '522e80b0814ba9d5e792933ca7196200d8acdbc7bd6440e660a7ee267d6a66db',
  piVersion: readerPackage.piVersion,
  piLicenseSha256: readerPackage.piLicenseSha256,
  rolldown: readerPackage.rolldown,
  sources: {
    '@earendil-works/pi-coding-agent': {
      version: readerPackage.piVersion,
      sha256: readerPackage.sources['@earendil-works/pi-coding-agent'].sha256,
      files: [
        'package.json',
        'dist/core/tools/edit-diff.js',
        'dist/core/tools/edit.js',
        'dist/core/tools/tool-definition-wrapper.js',
        'dist/core/tools/write.js',
        'dist/utils/text.js',
      ],
    },
    typebox: readerPackage.sources.typebox,
  },
} as const
