import react from '@vitejs/plugin-react'
export default { root: new URL('.', import.meta.url).pathname, plugins: [react()], server: { port: 5199, fs: { strict: false } } }
