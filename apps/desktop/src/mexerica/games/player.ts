import { safeFileName } from '../../../shared/mexerica/deliverables-zip'
import { isRtlLocale, locale, t } from '../../i18n'

import art from './gameArt.js?raw'
import runtime from './runtime.js?raw'
import simulation from './simulation.js?raw'

import type { Game, Labels } from './project'

export function labels(): Labels {
  return {
    play: t('Play game'),
    pause: t('Pause'),
    resume: t('Resume'),
    restart: t('Restart'),
    sound: t('Sound'),
    win: t('Victory'),
    lose: t('Game over'),
    collect: t('Collect the gems'),
    survive: t('Dodge until time runs out'),
    deliver: t('Bring gems to the center'),
    level: t('Level'),
    controls: t('Arrows or drag to move'),
    magnet: t('Magnet'),
    shield: t('Shield'),
    freeze: t('Freeze'),
  }
}

// Only the bundled engine is executable. Keep all authored strings inside inert JSON.
export function gameHtml(game: Game, test?: number, preview = false) {
  const nonce = crypto.randomUUID().replaceAll('-', '')
  const data = JSON.stringify([game, labels()]).replaceAll('<', '\\u003c')

  return `<!doctype html>
<html lang="${locale}" dir="${isRtlLocale(locale) ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<title>Mexerica Games</title>
<style nonce="${nonce}">
*{box-sizing:border-box}
html{background:#0c1422;color:#f4faff;font:15px system-ui,sans-serif}
body{margin:0 auto;max-width:760px;padding:clamp(8px,2vw,18px);text-align:center}
h1{margin:0 0 10px;letter-spacing:-.03em;font-size:clamp(18px,4vw,26px);overflow-wrap:anywhere}
canvas{display:block;width:100%;touch-action:none;border-radius:12px}
p{font-size:14px;color:#cee0e9;margin:10px 0;line-height:1.45}
nav{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:10px 0}
button{border:none;color:inherit;background:#22354c;border-radius:10px;padding:10px;font:bold 14px system-ui;cursor:pointer;min-height:44px;overflow-wrap:anywhere}
#play,button[aria-pressed=true]{background:#96f5dc;color:#0c1422}
button:focus-visible{outline:2px solid white}button:disabled{opacity:.6}
</style></head>
<body><script type="application/json" id="project">${data}</script>
<script type="module" nonce="${nonce}">
${simulation}
${art}
${runtime}
const [project, strings] = JSON.parse(document.getElementById('project').textContent)
document.title = project.title
runGame(project, strings, ${test ?? 0})
${preview ? `new ResizeObserver(()=>parent.postMessage({height:document.body.offsetHeight},'*')).observe(document.body)` : ''}
${
  test !== undefined
    ? `new MutationObserver(() => {
  const {phase} = document.body.dataset
  parent.postMessage({phase},'*')
}).observe(document.body,{attributes:true,attributeFilter:['data-phase']})`
    : ''
}
</script></body></html>`
}

export function saveGame(game: Game, offline: boolean) {
  const link = document.createElement('a')

  link.download = safeFileName(game.title, offline ? '.html' : '.json', 'game')
  const file = offline
    ? new Blob([gameHtml(game)], { type: 'text/html' })
    : new Blob([JSON.stringify(game, null, 2)], { type: 'application/json' })

  link.href = URL.createObjectURL(file)
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
}
