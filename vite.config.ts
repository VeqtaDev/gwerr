import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

/**
 * Le projet et le moteur vivent dans des modules : remplacés à chaud, ils existeraient en double, et les boutons
 * écouteraient l'ancien. Un changement hors des composants recharge donc la page ; le projet ouvert est gardé.
 */
const wholeState: Plugin = {
  name: 'gwerr-recharge',
  handleHotUpdate({ file, server }) {
    if (!/\/src\/.*\.(ts|js|wasm)$/.test(file) || file.endsWith('.test.ts')) return
    server.ws.send({ type: 'full-reload' })
    return []
  },
}

/** `--mode installer` fabrique la fenêtre d'installation (installer.html), à part de l'application ; uninstall.html en fait partie. */
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), wholeState],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  ...(mode === 'installer' && { publicDir: false as const }),
  build: { target: 'es2023', ...(mode === 'installer' ? { outDir: 'dist-installer', rolldownOptions: { input: 'installer.html' } } : { rolldownOptions: { input: ['index.html', 'uninstall.html'] } }) },
}))
