import { updateEngine } from '../../apps/desktop/electron/mexerica/engine-update-run.ts'
import { engineVersion } from '../../apps/desktop/electron/mexerica/engine-update-run.ts'
const [bin, vazio] = process.argv.slice(2)
const sep = process.platform === 'win32' ? ';' : ':'
const env = { ...process.env, npm_config_prefix: vazio }
for (const k of Object.keys(env)) if (k.toLowerCase() === 'path') { const v = env[k]; delete env[k]; env.PATH = bin + sep + v }
console.log('versao', await engineVersion('opencode', env))
const t = Date.now(), corta = setTimeout(() => { console.log('TRAVOU 45 s'); process.exit(3) }, 45_000)
await updateEngine('opencode', 'self', env).then(() => console.log('ok'), (e) => console.log('recusou:', e.message))
clearTimeout(corta); console.log('levou', Date.now() - t, 'ms; versao', await engineVersion('opencode', env)); process.exit(0)
