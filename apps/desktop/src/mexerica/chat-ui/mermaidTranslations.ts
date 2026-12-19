import { t } from '../../i18n'

import type { StreamdownTranslations } from 'streamdown'

/** Maps Streamdown's Mermaid and code control labels to the active locale. */
export function getMermaidTranslations(): Partial<StreamdownTranslations> {
  return {
    close: t('Close'),
    copied: t('Copied'),
    copyCode: t('Copy code'),
    downloadDiagram: t('Download diagram'),
    downloadDiagramAsMmd: t('Download as MMD'),
    downloadDiagramAsPng: t('Download as PNG'),
    downloadDiagramAsSvg: t('Download as SVG'),
    errorMermaid: t('Could not render diagram'),
    exitFullscreen: t('Exit fullscreen'),
    mermaidAriaLabel: t('Mermaid diagram'),
    mermaidFormatMmd: t('MMD'),
    mermaidFormatPng: t('PNG'),
    mermaidFormatSvg: t('SVG'),
    resetView: t('Reset view'),
    viewFullscreen: t('View fullscreen'),
    zoomIn: t('Zoom in'),
    zoomOut: t('Zoom out'),
  }
}

/** The diagram block's header label in the active locale, for the rule in mermaid.css. */
export function setDiagramLabel(root: {
  style: { setProperty: (name: string, value: string) => void }
}) {
  root.style.setProperty('--mexerica-diagram-label', JSON.stringify(t('Diagram')))
}
