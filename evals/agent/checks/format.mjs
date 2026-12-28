// Prettier on the files the agent changed.
import { changedFiles, finish, run } from './changed.mjs'

const files = changedFiles().filter((file) =>
  /\.(js|jsx|mjs|cjs|ts|tsx|json|css|html|md|ya?ml)$/.test(file),
)
const { code, out } = files.length
  ? run('node_modules/.bin/prettier', ['--ignore-unknown', '--check', '--', ...files])
  : { code: 0 }

finish(code === 0 ? [] : [out.trim()])
