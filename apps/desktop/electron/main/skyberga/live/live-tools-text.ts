// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export const permitsReplacement = (platform: NodeJS.Platform, role: unknown, text: string) =>
  platform === 'win32' &&
  (role === 'AXTextField' || role === 'AXTextArea' || role === 'AXComboBox') &&
  !/\[redacted\]/iu.test(text)
