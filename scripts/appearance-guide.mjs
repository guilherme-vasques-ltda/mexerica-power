// Run node scripts/appearance-guide.mjs after changing Desktop's Appearance labels.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const desktop = new URL('../apps/desktop/src/', import.meta.url)
const output = new URL('../apps/backend/src/mexerica/berga/appearance.json', import.meta.url)
const names = [
  'Settings',
  'Appearance',
  'Time format',
  'System',
  '12-hour',
  '24-hour',
  'Technical activity',
  'Show everything',
  'Hide successful steps',
  'Hide technical steps',
  'Zen mode',
  'Tips while you wait',
]
const labels = { en: names }

for (const file of readdirSync(new URL('i18n/locales/', desktop)).sort()) {
  if (!file.endsWith('.json')) continue
  const locale = JSON.parse(readFileSync(new URL('i18n/locales/' + file, desktop), 'utf8'))

  labels[file.slice(0, -5)] = names.map((name) => {
    if (!locale[name]) throw new Error(file + ' missing ' + name)

    return locale[name]
  })
}
writeFileSync(output, JSON.stringify(labels, null, 2) + '\n')
