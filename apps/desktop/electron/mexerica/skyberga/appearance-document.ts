export type AppearanceDocument = {
  documentElement: { setAttribute: (name: string, value: string) => void } | null
  addEventListener: (
    name: 'DOMContentLoaded',
    listener: () => void,
    options: { once: true },
  ) => void
}
