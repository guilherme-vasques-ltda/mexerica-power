import { describe, expect, test } from 'bun:test'

import { demoteEmbeddedH1, headingOf, markdownLines } from './prompt-hygiene'

describe('demoteEmbeddedH1', () => {
  test('a top title goes down, and the ones under it go down with it', () => {
    expect(demoteEmbeddedH1('# Security\n\nText\n\n## Keys\n\n###### Last')).toBe(
      '## Security\n\nText\n\n### Keys\n\n###### Last',
    )
    expect(demoteEmbeddedH1('# Security\n## Keys', 4)).toBe('#### Security\n##### Keys')
  })

  test('text with no top title stays byte for byte', () => {
    const text = '## Keys\r\n\r\n#hashtag, C# and #1\n    # indented code\n'

    expect(demoteEmbeddedH1(text)).toBe(text)
    expect(demoteEmbeddedH1('')).toBe('')
  })

  test('code blocks stay intact, whatever fence they use', () => {
    const code = '```sh\n# install\n```\n\n~~~\n# also code\n```\n# still code\n~~~~'

    expect(demoteEmbeddedH1(`# Setup\n\n${code}\n\n# Next`)).toBe(`## Setup\n\n${code}\n\n## Next`)
    expect(demoteEmbeddedH1('# A\n```\n# never closed')).toBe('## A\n```\n# never closed')
  })

  test('a code block a list item opens stays intact, and what follows it does not escape', () => {
    for (const code of ['- ```md\n  # code\n  ```', '10. ~~~\n    # code\n    ~~~'])
      expect(demoteEmbeddedH1(`${code}\n# Next`)).toBe(`${code}\n## Next`)
    expect(demoteEmbeddedH1('- ```\n\n  # code\n# Next')).toBe('- ```\n\n  # code\n## Next')
    expect(demoteEmbeddedH1('- ```\n      ```\n  # code\n\n# Next')).toBe(
      '- ```\n      ```\n  # code\n\n## Next',
    )
  })

  test('Windows line ends, tabs, indents and empty titles count too', () => {
    expect(demoteEmbeddedH1('# A\r\n   # B\r\n#\tC\r\n#')).toBe('## A\r\n   ## B\r\n##\tC\r\n##')
  })
})

test('lines keep their offsets', () => {
  const text = 'é 👋\r\n# B\n\nC'

  for (const line of markdownLines(text))
    expect(text.slice(line.start, line.start + line.text.length)).toBe(line.text)
})

test('a closed heading reads as its title', () => {
  expect(headingOf('## Tone ##')).toEqual({ level: 2, title: 'Tone' })
  expect(headingOf('####### seven')).toBeNull()
})
