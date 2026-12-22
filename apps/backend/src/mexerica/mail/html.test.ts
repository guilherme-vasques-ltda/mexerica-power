import { expect, test } from 'bun:test'

import { cleanHtml, inlineImageIds } from './html'

const show = (html: string, images = false, inline = new Map<string, string>()) =>
  cleanHtml(html, { images, inline })

test('nothing that runs, submits, embeds or loads outside styles gets through', () => {
  const { html } = show(`
    <script>steal()</script><style>@import 'https://t.example/x.css'</style>
    <link rel="stylesheet" href="https://t.example/x.css"><meta http-equiv="refresh" content="0;url=https://t.example">
    <base href="https://t.example/"><iframe src="https://t.example"></iframe><object data="x"></object>
    <form action="https://t.example"><input name="password"><button>Go</button></form>
    <svg onload="steal()"><image href="https://t.example/i.png"/></svg>
    <p onclick="steal()" id="x" class="y">text</p>
    <a href="javascript:steal()">one</a><a href="data:text/html,x">two</a><a href=" jAvAsCrIpT:steal()">three</a>
    <video src="https://t.example/v.mp4" poster="https://t.example/p.png"></video>`)

  expect(html).not.toMatch(
    /<(script|style|link|meta|base|iframe|object|form|input|button|svg|image|video)\b/iu,
  )
  expect(html).not.toMatch(/on\w+=|javascript:|data:|t\.example|class=|\sid=/iu)
  expect(html).toContain('text')
})

test('styles keep looks and never a request, even when written with escapes', () => {
  for (const style of [
    'background:url(https://t.example/a.png)',
    'background-color:url(https://t.example/a.png)',
    String.raw`background-color:u\72l(https://t.example/a.png)`,
    'width:expression(steal())',
    'font-family:var(--x)',
    'position:fixed;top:0',
  ])
    expect(show(`<p style="${style}">x</p>`).html).not.toMatch(
      /t\.example|expression|var\(|position|\\/iu,
    )
  expect(show('<p style="color:#333;padding:4px 8px">x</p>').html).toContain('color:#333')
})

test('remote images wait for the person and are counted', () => {
  const mail =
    '<img src="https://t.example/a.png"><img src="//t.example/b.png"><img src="http://t.example/c.png" srcset="https://t.example/d.png 2x">'

  expect(show(mail)).toEqual({ html: '', blockedImages: 3 })
  const shown = show(mail, true)

  expect(shown.blockedImages).toBe(0)
  expect(shown.html.match(/src="https:/gu)).toHaveLength(3)
  expect(shown.html).not.toContain('srcset')
})

test('images that came inside the message are shown without a request', () => {
  const inline = new Map([['logo@x', 'data:image/png;base64,aW1hZ2U=']])
  const mail = '<img src="cid:logo%40x"><img src="cid:absent"><img src="file:///etc/passwd">'

  expect(inlineImageIds(mail)).toEqual(['logo@x', 'absent'])
  expect(show(mail, false, inline)).toEqual({
    html: '<img src="data:image/png;base64,aW1hZ2U=" />',
    blockedImages: 0,
  })
})

test('links open apart from the app', () => {
  expect(show('<a href="https://example.com" target="_top">x</a>').html).toBe(
    '<a href="https://example.com" target="_blank" rel="noopener noreferrer">x</a>',
  )
})
