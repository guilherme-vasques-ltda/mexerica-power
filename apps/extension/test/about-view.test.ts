import { expect, test } from 'bun:test'

class FakeNode {
  children: FakeNode[] = []
  attributes: Record<string, string> = {}
  listeners: Record<string, () => Promise<void> | void> = {}
  className = ''
  textContent = ''
  id = ''
  href = ''
  target = ''
  rel = ''
  type = ''
  constructor(public tagName: string) {}
  append(...nodes: FakeNode[]) {
    this.children.push(...nodes)
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value
  }
  addEventListener(name: string, listener: () => void) {
    this.listeners[name] = listener
  }
  get lastElementChild(): FakeNode | null {
    return this.children.at(-1) ?? null
  }
  all(): FakeNode[] {
    return [this, ...this.children.flatMap((child) => child.all())]
  }
  text(): string {
    return this.textContent + this.children.map((child) => child.text()).join(' ')
  }
}

Object.assign(globalThis, { document: { createElement: (tag: string) => new FakeNode(tag) } })

const { extensionAbout } = await import('../src/shared/about')
const { createAboutSection } = await import('../src/shared/about-view')
const { setLocale } = await import('../src/shared/i18n')

const render = (version: unknown) =>
  createAboutSection(extensionAbout('pt-BR', () => ({ version }))) as unknown as FakeNode

test('About lists verified destinations once, with the store as the update link', () => {
  setLocale('pt-BR')
  const section = render('1.4.2')
  const links = section.all().filter((node) => node.tagName === 'a')
  const hrefs = links.map((link) => link.href)
  const store = 'https://chromewebstore.google.com/detail/pnljfiofbejipilpehifomcblmafddlf'

  expect(hrefs.filter((href) => href === store)).toHaveLength(1)
  expect(links.find((link) => link.href === store)?.text()).toContain('Buscar atualizações')
  expect(hrefs).toContain('https://mexerica.app/privacidade/')
  expect(hrefs).toContain('https://mexerica.app/pt/download/#iphone')
  expect(hrefs.some((href) => /apps\.apple|play\.google|\.apk/u.test(href))).toBe(false)
  expect(
    links.every((link) => link.target === '_blank' && link.rel === 'noopener noreferrer'),
  ).toBe(true)
  expect(section.text()).toContain('Beta no TestFlight com vagas limitadas')
  expect(section.text()).toContain('Estas são as políticas do produto.')
})

test('copying reports success or a denied clipboard without hiding the version', async () => {
  setLocale('pt-BR')
  const writes: string[] = []
  const section = render('1.4.2')
  const button = section.all().find((node) => node.tagName === 'button')!
  const status = section.all().find((node) => node.attributes.role === 'status')!

  Object.assign(globalThis.navigator, {
    clipboard: { writeText: (value: string) => Promise.resolve(void writes.push(value)) },
  })
  await button.listeners.click?.()
  expect(writes).toEqual(['1.4.2'])
  expect(status.textContent).toBe('Versão copiada')
  Object.assign(globalThis.navigator, {
    clipboard: { writeText: () => Promise.reject(new Error('denied')) },
  })
  await button.listeners.click?.()
  expect(status.textContent).toBe('Não deu para copiar. Selecione a versão e copie à mão.')
  expect(section.text()).toContain('1.4.2')
})

test('without a valid version there is nothing to copy, and the links stay', () => {
  setLocale('pt-BR')
  const section = render({})

  expect(section.all().some((node) => node.tagName === 'button')).toBe(false)
  expect(section.text()).toContain('Versão indisponível')
  expect(section.all().filter((node) => node.tagName === 'a').length).toBeGreaterThan(10)
})
