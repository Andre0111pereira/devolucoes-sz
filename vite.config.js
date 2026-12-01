import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import demoDb from './demo-db-plugin.js'

// base './' permite publicar em qualquer subpasta (ex.: GitHub Pages).
// Modos:
//  - (padrão)  demonstração com dados de exemplo
//  - campo     teste em campo pela rede da empresa, começando vazio ("npm run campo")
//  - online    versão de teste publicada no claude.ai ("npm run build:online")
// Os modos são definidos aqui (e não em arquivos .env) para funcionar mesmo se a pasta for copiada.
export default defineConfig(({ mode }) => ({
  plugins: [react(), demoDb()],
  base: './',
  define: {
    ...(mode === 'campo' ? { 'import.meta.env.VITE_ZERADO': JSON.stringify('1') } : {}),
    ...(mode === 'online' ? { 'import.meta.env.VITE_MODO': JSON.stringify('online') } : {}),
  },
  build: mode === 'online'
    ? { outDir: 'dist-online', cssCodeSplit: false, rollupOptions: { output: { inlineDynamicImports: true } } }
    : {},
}))
