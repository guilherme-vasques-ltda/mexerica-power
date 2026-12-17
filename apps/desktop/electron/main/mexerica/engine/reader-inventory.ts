export const readerPackage = {
  format: 'esm',
  variant: 'node',
  file: 'reader.mjs',
  sha256: '86aa12dbd9a26339808644cab5abaa5a32a2c724c5031adee68403d86acab2ef',
  notices: 'READER-THIRD-PARTY-NOTICES.txt',
  noticesSha256: 'c70248a8c132bf33e8e069658a50ea597746883c4fdd7d9936967ef4222a7d67',
  piVersion: '1.8.0',
  piLicenseSha256: '4780a6e9d4b2213784027092b8f305d49059728495fab1ddb93f3c6fb8b283c7',
  rolldown: {
    version: '1.1.5',
    creditsSha256: 'a877291d800ed43692f3f9ae09d8e01cc6f7293ad39d43896059c188ffbb8b7c',
  },
  sources: {
    '@earendil-works/pi-coding-agent': {
      version: '1.8.0',
      sha256: '32b0ba6dc151a4ca3ef46384e7a62835df5a785f74f81ba0cf11d7be2a5db6bc',
      files: [
        'package.json',
        'dist/core/tools/find.js',
        'dist/core/tools/ls.js',
        'dist/core/tools/path-utils.js',
        'dist/core/tools/read.js',
        'dist/core/tools/tool-definition-wrapper.js',
        'dist/core/tools/truncate.js',
        'dist/utils/image-process.js',
        'dist/utils/paths.js',
      ],
    },
    typebox: {
      version: '1.3.27',
      sha256: '5a288bcd3d68f44567de84b185e04d205ef7d5b53602846bc3db30fdd219dda3',
    },
  },
} as const
