import { t } from '../../i18n'

import type { StreamdownTranslations } from 'streamdown'

/** Maps Streamdown's built-in control labels to the app's active locale. */
export function getStreamdownTranslations(): Partial<StreamdownTranslations> {
  return {
    close: t('Close'),
    copied: t('Copied'),
    copyCode: t('Copy code'),
    copyLink: t('Copy link'),
    copyTable: t('Copy table'),
    copyTableAsCsv: t('Copy as CSV'),
    copyTableAsMarkdown: t('Copy as Markdown'),
    copyTableAsTsv: t('Copy as TSV'),
    downloadFile: t('Download file'),
    downloadTable: t('Download table'),
    downloadTableAsCsv: t('Download as CSV'),
    downloadTableAsMarkdown: t('Download as Markdown'),
    exitFullscreen: t('Exit fullscreen'),
    tableFormatCsv: t('CSV'),
    tableFormatMarkdown: t('Markdown'),
    tableFormatTsv: t('TSV'),
    viewFullscreen: t('View fullscreen'),
  }
}
