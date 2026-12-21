/** The team's base response style: below team and personal instructions on tone and format. */
export function renderResponseStyle(style: string | null | undefined): string | null {
  if (!style) return null

  return [
    '<nuphos_response_style>',
    'Base style. Team and personal instructions win on tone and format.',
    '',
    style,
    '</nuphos_response_style>',
  ].join('\n')
}
