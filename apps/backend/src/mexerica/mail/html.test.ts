import { expect, test } from 'bun:test'

import { cleanHtml, inlineImageIds, textOfHtml } from './html'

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

test('a message with too many tags is shown up to a point, and quickly', () => {
  for (const tag of ['<div>', '<b>', '<x>', '<div>a']) {
    const started = performance.now()
    const { truncated } = show(tag.repeat(Math.floor((1024 * 1024) / tag.length)))

    expect(truncated).toBe(true)
    expect(performance.now() - started).toBeLessThan(1000)
  }
  const styled = performance.now()

  expect(show(`<p style="${'color:red;'.repeat(100_000)}">x</p>`).html).toBe('<p>x</p>')
  expect(performance.now() - styled).toBeLessThan(1000)
  const address = `https://example.com/${'&lt!---->'.repeat(40_000)}`
  const linked = performance.now()

  expect(show(`<a href="${address}">x</a><img src="${address}">`, true).html).toBe(
    '<a target="_blank" rel="noopener noreferrer">x</a>',
  )
  expect(performance.now() - linked).toBeLessThan(1000)
  const long = `https://example.com/?q=${'a'.repeat(7000)}`

  expect(show(`<a href="${long}">x</a>`).html).toContain(long)
  const whole = show('<p>one</p>'.repeat(10_000))

  expect(whole.truncated).toBeUndefined()
  expect(whole.html.match(/one/gu)).toHaveLength(10_000)
})

test('one image shown many times does not multiply without end', () => {
  const inline = new Map([['a', `data:image/png;base64,${'A'.repeat(1024 * 1024)}`]])
  const { html } = show('<img src="cid:a">'.repeat(200), false, inline)

  expect(html.length).toBeGreaterThan(1024 * 1024)
  expect(html.length).toBeLessThan(33 * 1024 * 1024)
})

test('the words of an HTML message keep their lines and nothing else', () => {
  const words = (html: string) => textOfHtml(show(html).html)

  expect(
    words(
      '<style>p{}</style><h1>Hi &amp; bye</h1>\n<p>one<br>two  <b>bold</b></p><p></p><p></p><table><tr><td>a</td><td>1 &lt; 2</td></tr></table><script>x()</script>',
    ),
  ).toBe('Hi & bye\none\ntwo bold\n\na 1 < 2')
  expect(words('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;')
  const started = performance.now()

  words('<b> </b>'.repeat(14_000) + '&lt;'.repeat(100_000))
  textOfHtml('<br'.repeat(300_000))
  expect(performance.now() - started).toBeLessThan(2000)
})
