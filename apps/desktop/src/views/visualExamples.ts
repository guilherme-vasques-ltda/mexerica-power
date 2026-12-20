import { locale, t } from '../i18n/index.ts'

import type { MapContents } from '../architecture/schema.ts'
import type { DesignPage, DesignFrame } from '../design/schema.ts'

export function mapStart(example: boolean): MapContents {
  const steps = example ? [t('Receive order'), t('Notify stockroom'), t('Prepare order')] : []
  const nodes = steps.map((label, i) => ({
    id: `step-${String(i)}`,
    label,
    owner: [t('Sales'), undefined, 'Ana'][i],
    kind: 'abstract',
    position: { x: 80 + i * 300, y: 100 },
  }))

  return {
    nodes,
    views: [
      {
        id: 'flow',
        name: t('Overview'),
        nodeStyles: example
          ? {
              'step-0': { color: '#3A7023' },
              'step-1': { color: '#B4530A' },
              'step-2': { color: '#3A7023' },
            }
          : {},
        edges: nodes.slice(1).map((node, i) => ({
          id: `link-${String(i)}`,
          source: nodes[i].id,
          target: node.id,
        })),
      },
    ],
  }
}

export function screenStart(example: boolean): DesignPage[] {
  const page: DesignPage = {
    id: 'first',
    name: t('Page {page}', { page: 1 }),
    objects: [],
    links: [],
  }

  if (!example) return [page]
  const title = t('Store pickup')
  const confirm = t('Confirm pickup')
  const screen = (id: string, label: string, x: number, body: string): DesignFrame => ({
    id,
    title: label,
    type: 'frame',
    x,
    y: 60,
    width: 360,
    height: 640,
    html: `<!doctype html><html lang="${locale}"><meta charset="utf-8"><style>
    body{margin:0;background:#fff8ee;color:#2a1c14;padding:34px 26px;font:18px/1.5 system-ui;background:linear-gradient(#f3e9da,#fff8ee 60%);min-height:100vh;box-sizing:border-box}
    h1{font-size:30px;line-height:1.2;margin:36px 0 16px}
    small{color:#3a7023;font-weight:600}button{background:#b4530a;color:white;font:inherit;
    border:none;border-radius:12px;padding:14px;width:100%;margin-top:42px;cursor:pointer}
    button+button{margin-top:10px;background:transparent;color:#7a3708;border:1px solid currentColor}
    </style><small>CASA LIMA &nbsp; / &nbsp; #042</small><div style="width:76px;height:76px;border-radius:22px;background:#e4eed6;color:#3a7023;display:grid;place-items:center;margin-top:48px"><svg viewBox="0 0 24 24" width="42" stroke="currentColor" fill="none" stroke-width="1.5" stroke-linejoin="round"><path d="${id === 'unavailable' ? 'M12 5v9 M12 18v1' : id !== 'done' ? 'M4 8h16l1 13H3z M8 10V6a4 4 0 0 1 8 0v4' : 'M4 12l5 5L20 6'}"/></svg></div><h1>${label}</h1>${body}</html>`,
  })
  const done = t('Pickup confirmed')
  const unavailable = t('Time unavailable')
  const change = t('Choose another time')

  page.objects = [
    screen(
      'order',
      title,
      50,
      `<p>${t('Location')} · Centro</p><p>${t('Today')} · 14:00 – 18:00</p><button data-goto="done">${confirm}</button><button data-goto="unavailable">${unavailable}</button>`,
    ),
    screen(
      'done',
      done,
      510,
      `<p>${t('Show order number 042 at the counter.')}</p><button data-goto="order">${t('Restart')}</button>`,
    ),
    screen(
      'unavailable',
      unavailable,
      970,
      `<p>${t('This time is full. You can still change it.')}</p><button data-goto="alternate">${change}</button>`,
    ),
    screen(
      'alternate',
      change,
      1430,
      `<p>${t('Location')} · Centro</p><p>${t('Today')} · 18:00 – 20:00</p><button data-goto="done">${confirm}</button>`,
    ),
  ]
  page.links = [
    { id: 'confirm', source: 'order', target: 'done', label: confirm },
    { id: 'full', source: 'order', target: 'unavailable', label: unavailable },
    { id: 'retry', source: 'unavailable', target: 'alternate', label: change },
    { id: 'alternate-confirm', source: 'alternate', target: 'done', label: confirm },
  ]

  return [page]
}
