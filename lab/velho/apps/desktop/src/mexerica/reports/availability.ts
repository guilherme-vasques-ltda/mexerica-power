const REPORT_PDF_ENABLED = true as boolean

export const canPrintReports = () =>
  REPORT_PDF_ENABLED && typeof window.api?.mexericaReportPdf === 'function'
