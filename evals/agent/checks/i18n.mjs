// Every language has every string the app uses, sorted, with the product's own words.
import { finish, run } from './changed.mjs'

const desktop = run(
  'node',
  [
    '--experimental-strip-types',
    '--experimental-test-module-mocks',
    '--test',
    ...['i18n', 'jobWords', 'productWords', 'sourceText', 'frenchWording'].map(
      (name) => `src/i18n/${name}.test.ts`,
    ),
  ],
  'apps/desktop',
)
const all = run('node', ['scripts/i18n-check.mjs'])

finish(
  [
    desktop.code
      ? desktop.out
          .split('\n')
          .filter((l) => /✖|: run |AssertionError/.test(l))
          .slice(0, 12)
          .join('\n')
      : '',
    all.code ? all.out.slice(-600) : '',
  ].filter(Boolean),
)
