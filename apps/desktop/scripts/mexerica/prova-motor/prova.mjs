// Proof only, never merged: the Desktop of this commit builds and packs on this machine.
import { execSync } from 'node:child_process'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../../../../..')
const desktop = resolve(root, 'apps/desktop')
const sh = (command, cwd = root) => execSync(command, { cwd, stdio: 'inherit' })

sh('git sparse-checkout disable')
sh('npm install --global pnpm@10')
sh('pnpm install --frozen-lockfile', desktop)
sh('node node_modules/vite/bin/vite.js build', desktop)
console.log(`built on ${process.platform}-${process.arch}`)
