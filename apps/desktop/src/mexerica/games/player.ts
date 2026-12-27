import { safeFileName } from '../../../shared/mexerica/deliverables-zip'
import { isRtlLocale, locale, t } from '../../i18n'

import cargo from './cargo.js?raw'
import art from './gameArt.js?raw'
import lagoon from './lagoon.js?raw'
import { gameArchive } from './media'
import mediaRuntime from './mediaRuntime.js?raw'
import runtime from './runtime.js?raw'
import simulation from './simulation.js?raw'

import type { GameMedia } from './media'
import type { Game, Labels } from './project'

export function labels(custom = false): Labels {
  return {
    play: t('Play game'),
    pause: t('Pause'),
    resume: t('Resume'),
    restart: t('Restart'),
    retry: t('Retry'),
    sound: t('Sound'),
    win: t('Victory'),
    lose: t('Game over'),
    collect: custom ? t('Collect the items') : t('Collect the gems'),
    survive: t('Dodge until time runs out'),
    deliver: custom ? t('Bring the items to the center') : t('Bring gems to the center'),
    level: t('Level'),
    deliverHome: custom ? t('Bring the items home') : t('Bring gems home'),
    next: t('Next level'),
    arrows: t('Move with the arrow keys'),
    wasd: t('Move with WASD'),
    drag: t('Arrows or drag to move'),
    timeout: t('Time ran out'),
    noLives: t('No lives left'),
    controls: t('Arrows or drag to move'),
    magnet: t('Magnet'),
    shield: t('Shield'),
    freeze: t('Freeze'),
  }
}

// Only the bundled engine is executable. Keep all authored strings inside inert JSON.
export function gameHtml(game: Game, test?: number, preview = false, media: GameMedia = {}) {
  const nonce = crypto.randomUUID().replaceAll('-', '')
  const data = JSON.stringify([
    game,
    labels(game.layout === 'fixed' || !!media.gem),
    media,
  ]).replaceAll('<', '\\u003c')

  return `<!doctype html>
<html lang="${locale}" dir="${isRtlLocale(locale) ? 'rtl' : 'ltr'}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; media-src data:; base-uri 'none'; form-action 'none'">
<title>Mexerica Games</title>
<style nonce="${nonce}">
*{box-sizing:border-box}
html{background:#0c1422;color:#f4faff;font:15px system-ui,sans-serif}
body{margin:0 auto;max-width:760px;padding:clamp(8px,2vw,18px);text-align:center}
h1{margin:0 0 10px;letter-spacing:-.03em;font-size:clamp(18px,4vw,26px);overflow-wrap:anywhere}
section{position:relative}
section #play{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:max-content;max-width:90%;box-shadow:0 4px 20px #00152280}
canvas{display:block;width:100%;touch-action:none;border-radius:12px}
p:empty{display:none}p{overflow-wrap:anywhere;font-size:14px;color:#cee0e9;margin:10px 0;line-height:1.45}
nav{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:10px 0}
button{border:none;color:inherit;background:#22354c;border-radius:10px;padding:10px;font:bold 14px system-ui;cursor:pointer;min-height:44px;overflow-wrap:anywhere}
#play,button[aria-pressed=true]{background:#96f5dc;color:#0c1422}
button:focus-visible{outline:2px solid white}button:disabled{opacity:.6}
@media(max-height:500px) and (min-aspect-ratio:3/2){
body{max-width:none;display:grid;grid-template-columns:min(61vw,calc((100svh - 24px) * 4 / 3)) 1fr;grid-template-rows:auto auto 1fr auto;gap:4px 12px;padding:10px;align-items:start}
section{grid-column:1;grid-row:1/5;position:sticky;top:10px}
h1,p,nav{grid-column:2;margin:0}p{font-size:13px;line-height:1.3}
}
</style></head>
<body><script type="application/json" id="project">${data}</script>
<script type="module" nonce="${nonce}">
${simulation}
${lagoon}
${cargo}
${art}
${mediaRuntime}
${runtime}
const [project, strings, assets] = JSON.parse(document.getElementById('project').textContent)
document.title = project.title
runGame(project, strings, ${test ?? 0}, assets)
${preview ? `new ResizeObserver(()=>parent.postMessage({height:document.body.offsetHeight},'*')).observe(document.body)` : ''}
${
  preview || test !== undefined
    ? `new MutationObserver(() => {
  parent.postMessage({...document.body.dataset},'*')
}).observe(document.body,{attributes:true,attributeFilter:['data-phase']})`
    : ''
}
</script></body></html>`
}

export function saveGame(game: Game, offline: boolean, media: GameMedia = {}) {
  const link = document.createElement('a')

  const packed = !offline && Object.keys(media).length > 0

  link.download = safeFileName(game.title, offline ? '.html' : packed ? '.zip' : '.json', 'game')
  const file = offline
    ? new Blob([gameHtml(game, undefined, false, media)], { type: 'text/html' })
    : packed
      ? new Blob([gameArchive(game, media)], { type: 'application/zip' })
      : new Blob([JSON.stringify(game, null, 2)], { type: 'application/json' })

  link.href = URL.createObjectURL(file)
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
}
