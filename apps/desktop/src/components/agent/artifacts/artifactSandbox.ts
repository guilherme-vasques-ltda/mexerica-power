// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { REPORT_SNAPSHOT } from '../../../mexerica/reports/snapshot.ts'

import { SANDBOX_CDNS } from './sandboxCdns.ts'

// The document an HTML artifact runs as. The frame is sandboxed without
// allow-same-origin, so the page gets an opaque origin: no app storage, no
// cookies, no reach into the window around it. What we add runs first: a
// policy that lets it load libraries only from a few CDNs and nothing else,
// links the user clicks are handed to the app, which opens them in the user's
// browser (the frame cannot open a window itself), in-page
// anchors still move the page's hash, and script errors are reported so the
// agent can be asked to fix them. The main process refuses the frame's own
// navigations (electron/main/visualize-frame-guard.ts), which the policy alone
// does not stop.

/** No popups or top navigation: a link reaches the browser only through the app, after a click. */
export const ARTIFACT_FRAME_SANDBOX = 'allow-scripts allow-forms allow-modals'
/** A card's thumbnail runs the page so it draws, but nothing it does can reach the user. */
export const ARTIFACT_THUMBNAIL_SANDBOX = 'allow-scripts'

const CDNS = SANDBOX_CDNS.join(' ')

/**
 * The downloaded file's policy (artifactExport.ts), except that libraries,
 * styles and fonts may come from the visualization's CDNs: nothing a page runs
 * can send anything out, and the file inlines those CDN files instead.
 */
export const ARTIFACT_POLICY = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' ${CDNS}`,
  `style-src 'unsafe-inline' ${CDNS}`,
  'img-src data: blob:',
  `font-src data: ${CDNS}`,
  'media-src data: blob:',
  'worker-src blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "require-trusted-types-for 'script'",
].join('; ')

/** Longest link a page may hand the app to open. */
export const ARTIFACT_LINK_MAX = 2048
const LINK = /^(?:https?:\/\/|mailto:)/i

const MESSAGE_TYPES = ['error', 'escape', 'click', 'arrow', 'blocked', 'open'] as const

export type ArtifactFrameMessage = {
  channel: string
  type: (typeof MESSAGE_TYPES)[number]
  message: string
}

/** What the page reports about a click, so a prototype around it can follow a link. */
export type ArtifactClick = {
  /** The `data-goto` of the clicked element or its ancestor. */
  goto: string | null
  /** The visible text of what was clicked. */
  text: string
  /** It is a link, a button, or something styled to be pressed. */
  clickable: boolean
  /** The page marks its own hotspots with `data-goto`, so nothing should be guessed. */
  declared: boolean
}

/**
 * Under `require-trusted-types-for 'script'`, the page's own script works as
 * before (this default policy passes HTML, scripts and script URLs through),
 * but a `javascript:` URL is refused. That is the only way a page could run
 * script in a frame it creates before the window's preload has taken WebRTC
 * away there (electron/preload-parts/subframe-lock.ts).
 */
export const TRUSTED_TYPES_DEFAULT =
  "try{trustedTypes.createPolicy('default',{createHTML:function(s){return s},createScriptURL:function(s){return s}," +
  'createScript:function(s,type,sink){return /^Location/.test(String(sink))?null:s}})}catch(e){}'

/** Error, key and click reporting every sandboxed page runs first; ends with `<base target="_blank">`. */
export function artifactBootstrap(channel: string, nonce = ''): string {
  // Kept ES5 and self-contained: it runs before any of the artifact's own code.
  const script = `(function(){
${TRUSTED_TYPES_DEFAULT}
var channel=${JSON.stringify(channel)};
function send(message){try{parent.postMessage({nuphosArtifact:channel,type:'error',message:String(message).slice(0,2000)},'*')}catch(e){}}
window.addEventListener('error',function(event){
var target=event.target;
if(target&&target!==window&&(target.tagName==='SCRIPT'||target.tagName==='LINK')){send('Could not load '+(target.src||target.href));return}
if(event.message)send(event.message+(event.lineno?' (line '+event.lineno+')':''))
},true);
window.addEventListener('unhandledrejection',function(event){var reason=event.reason;send('Unhandled rejection: '+(reason&&reason.message?reason.message:reason))});
window.addEventListener('keydown',function(event){if(event.key==='Escape'){try{parent.postMessage({nuphosArtifact:channel,type:'escape',message:''},'*')}catch(e){}}},true);
window.addEventListener('keydown',function(event){
if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||(event.key!=='ArrowLeft'&&event.key!=='ArrowRight'))return;
var t=event.target;if(t&&t.closest&&t.closest('input,textarea,select,[contenteditable]:not([contenteditable=false])'))return;
try{parent.postMessage({nuphosArtifact:channel,type:'arrow',message:event.key==='ArrowLeft'?'left':'right'},'*')}catch(e){}
});
document.addEventListener('click',function(event){
var link=event.target&&event.target.closest?event.target.closest('a[href]'):null;
if(!link)return;var href=link.getAttribute('href')||'';
if(href.charAt(0)==='#'){event.preventDefault();try{location.hash=href}catch(e){var el=document.getElementById(decodeURIComponent(href.slice(1)));if(el)el.scrollIntoView()}}
else if(/^javascript:/i.test(href)){event.preventDefault()}
},true);
document.addEventListener('click',function(event){
var t=event.target;if(!t||!t.closest)return;
var go=t.closest('[data-goto]');
if(${nonce ? 'true' : 'false'}&&!go&&t.closest('textarea,select,label,summary,[contenteditable]:not([contenteditable=false]),input:not([type=button]):not([type=submit])'))return;
var c=go||t.closest('a,button,[role=button],[onclick],input,select,label,summary');
if(!c){for(var n=t,i=0;n&&n.nodeType===1&&i<8;i++,n=n.parentElement){if(getComputedStyle(n).cursor==='pointer'){c=n;break}}}
var el=c||t;var text=(el.innerText||el.value||el.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,200);
try{parent.postMessage({nuphosArtifact:channel,type:'click',message:JSON.stringify({goto:go?go.getAttribute('data-goto'):null,text:text,clickable:!!c,declared:!!document.querySelector('[data-goto]')})},'*')}catch(e){}
},true);
})();`

  if (nonce) return `<script nonce="${nonce}">${script}</script>`

  return `<base target="_blank"><script>${script}</script>`
}

// A viewport when the page brought none, and defaults that keep media inside a
// narrow pane or a phone screen. :where() gives them no specificity, so the
// artifact's rules win. The downloaded file (artifactExport.ts) gets them too.
export const SANDBOX_FRAME_GUARD = `(function(){
var uncurry=Function.prototype.bind.bind(Function.prototype.call),gop=Object.getOwnPropertyDescriptor,Watch=MutationObserver;
function get(proto,name){return uncurry(gop(proto,name).get)}
function fn(proto,name){return uncurry(proto[name])}
var added=get(MutationRecord.prototype,'addedNodes'),nodeType=get(Node.prototype,'nodeType'),tag=get(Element.prototype,'tagName'),
count=get(NodeList.prototype,'length'),remove=fn(Element.prototype,'remove'),find=fn(Element.prototype,'querySelectorAll'),
observe=fn(Watch.prototype,'observe'),attach=fn(Element.prototype,'attachShadow');
var FRAMES='iframe,frame,object,embed,fencedframe',deep={childList:true,subtree:true};
function strip(node){
if(nodeType(node)!==1)return;var t=tag(node);
if(t==='IFRAME'||t==='FRAME'||t==='OBJECT'||t==='EMBED'||t==='FENCEDFRAME'){remove(node);return}
var found=find(node,FRAMES);for(var i=0,n=count(found);i<n;i++)remove(found[i])}
var watch=new Watch(function(records){for(var i=0;i<records.length;i++){var nodes=added(records[i]);for(var j=0,n=count(nodes);j<n;j++)strip(nodes[j])}});
observe(watch,document,deep);
Element.prototype.attachShadow=function(init){var root=attach(this,init);observe(watch,root,deep);return root};
delete Element.prototype.setHTMLUnsafe;delete ShadowRoot.prototype.setHTMLUnsafe;delete Document.parseHTMLUnsafe;
Document.prototype.write=Document.prototype.writeln=function(){};
})();`

const VIEWPORT =
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
const RESPONSIVE_DEFAULTS =
  '<style>:where(html){-webkit-text-size-adjust:100%;text-size-adjust:100%}' +
  ':where(img,video,canvas){max-width:100%;height:auto}' +
  ':where(svg,iframe,embed,object,table){max-width:100%}:where(pre){overflow-x:auto}</style>'
const HAS_VIEWPORT = /<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i

export function stripDeclarativeShadowRoots(html: string): string {
  return html.replace(/(?<![\w-])shadowrootmode(?=\s*=)/giu, 'data-removed-shadowrootmode')
}

/**
 * The artifact's markup after a fixed head: `head` first, so nothing the page
 * writes can come before it, then a charset, a viewport if the page brought
 * none, and the responsive defaults. The page is appended unparsed; the HTML
 * parser folds its own doctype, <html> and <head> into this document.
 */
export function withArtifactHead(html: string, head: string): string {
  const viewport = HAS_VIEWPORT.test(html) ? '' : VIEWPORT

  return `<!doctype html><html><head>${head}<meta charset="utf-8">${viewport}${RESPONSIVE_DEFAULTS}</head>${html}`
}

/**
 * The policy, then a script that takes WebRTC away (no policy covers it) and
 * reports each load the policy blocks, so the page can be fixed to carry it inline.
 */
function artifactLockdown(channel: string, nonce: string): string {
  const script = `(function(){
var channel=${JSON.stringify(channel)};
['RTCPeerConnection','webkitRTCPeerConnection','RTCDataChannel'].forEach(function(k){try{delete window[k];window[k]=undefined}catch(e){}});
document.addEventListener('securitypolicyviolation',function(event){var url=event.blockedURI;if(!/^[a-z][a-z0-9+.-]*:/i.test(url||''))return;
try{parent.postMessage({nuphosArtifact:channel,type:'blocked',message:String(url).slice(0,500)},'*')}catch(e){}});
function open(url){var ua=navigator.userActivation;
if(typeof url!=='string'||!/^(https?:\\/\\/|mailto:)/i.test(url)||url.length>${String(ARTIFACT_LINK_MAX)}||(ua&&!ua.isActive))return;
try{parent.postMessage({nuphosArtifact:channel,type:'open',message:url},'*')}catch(e){}}
window.addEventListener('click',function(event){
if(event.defaultPrevented)return;var t=event.target;var link=t&&t.closest?t.closest('a[href],area[href]'):null;if(!link)return;
event.preventDefault();open(link.href)});
window.open=function(url){try{open(new URL(String(url)).href)}catch(e){}return null};
})();`

  const policy = nonce
    ? [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        "style-src 'unsafe-inline'",
        'img-src data: blob:',
        'font-src data:',
        'media-src data: blob:',
        "connect-src 'none'",
        "form-action 'none'",
        "frame-src 'none'",
        "base-uri 'none'",
        "require-trusted-types-for 'script'",
      ].join('; ')
    : ARTIFACT_POLICY

  return (
    '<meta http-equiv="x-dns-prefetch-control" content="off">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    (nonce
      ? `<script nonce="${nonce}">${script}${SANDBOX_FRAME_GUARD}</script>`
      : `<script>${script}${SANDBOX_FRAME_GUARD}</script>`)
  )
}

// Inert parsing keeps refresh redirects and explicit link destinations out of
// the simulator. The bootstrap still reports data-goto and button clicks.
export function simulationHtml(html: string, doc: Document) {
  const template = doc.createElement('template')

  template.innerHTML = html
  for (const element of template.content.querySelectorAll(
    'meta,base,link,script,iframe,object,embed,animate,set',
  ))
    element.remove()
  for (const link of template.content.querySelectorAll('a,area')) {
    if (link.hasAttribute('href') || link.hasAttribute('xlink:href')) {
      link.setAttribute('href', '#')
      link.removeAttribute('xlink:href')
    }
    link.removeAttribute('target')
    link.removeAttribute('ping')
    link.removeAttribute('download')
  }

  return template.innerHTML
}

/** The artifact's markup with the bootstrap ahead of everything it loads. */
export function artifactSrcDoc(
  html: string,
  channel: string,
  simulation = false,
  printable = false,
): string {
  const nonce = simulation ? crypto.randomUUID().replaceAll('-', '') : ''

  return withArtifactHead(
    stripDeclarativeShadowRoots(html),
    artifactLockdown(channel, nonce) +
      artifactBootstrap(channel, nonce) +
      (printable && !simulation ? `<script>${REPORT_SNAPSHOT}</script>` : ''),
  )
}

export function readArtifactFrameMessage(
  data: unknown,
  channel: string,
): ArtifactFrameMessage | null {
  if (!data || typeof data !== 'object') return null
  const { nuphosArtifact, type, message } = data as Record<string, unknown>

  if (nuphosArtifact !== channel || typeof message !== 'string') return null
  const known = MESSAGE_TYPES.find((name) => name === type)

  return known ? { channel, type: known, message } : null
}

/** An SVG artifact as an image URL: an <img> never runs the markup's scripts. */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** A link the page asked the app to open, or null when it is not one to open. */
export function readArtifactLink(message: string): string | null {
  return LINK.test(message) && message.length <= ARTIFACT_LINK_MAX ? message : null
}

/** A click report from the page, or null when it is not one we can read. */
export function parseArtifactClick(message: string): ArtifactClick | null {
  try {
    const value = JSON.parse(message) as Record<string, unknown>

    return {
      goto: typeof value.goto === 'string' && value.goto ? value.goto : null,
      text: typeof value.text === 'string' ? value.text : '',
      clickable: value.clickable === true,
      declared: value.declared === true,
    }
  } catch {
    return null
  }
}
