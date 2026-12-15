import react from '@vitejs/plugin-react'
import autoprefixer from 'autoprefixer'
import tailwindcss from 'tailwindcss'
import { defineConfig } from 'vite'

import desktopTailwind from '../../tailwind.config.js'

export default defineConfig({
  root: 'test-fixtures/advisor',
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss({
          ...desktopTailwind,
          content: [...desktopTailwind.content, './test-fixtures/advisor/*.{tsx,html}'],
        }),
        autoprefixer(),
      ],
    },
  },
  build: { target: 'esnext', modulePreload: { polyfill: false } },
})
