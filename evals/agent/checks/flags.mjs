// A backend flag reaches the config module, .env.example and the production recipe.
import { finish, run } from './changed.mjs'

const recipe = run('bash', ['scripts/mexerica/receita-flags.sh'])
const sync = run('bun', ['test', 'src/config.env-sync.test.ts'], 'apps/backend')

finish(
  [recipe.code ? recipe.out.trim() : '', sync.code ? sync.out.trim().slice(-900) : ''].filter(
    Boolean,
  ),
)
