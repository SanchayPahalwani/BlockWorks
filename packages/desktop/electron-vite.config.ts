import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  main: {
    build: {
      outDir: 'dist-electron',
      lib: {
        entry: 'electron/main.ts',
      },
      rollupOptions: {
        external: ['@blockwork/data-engine'],
      },
    },
  },
  preload: {
    build: {
      outDir: 'dist-electron',
      lib: {
        entry: 'electron/preload.ts',
      },
    },
  },
  renderer: {
    root: 'src',
    build: {
      outDir: '../dist',
    },
    plugins: [vue()],
  },
})
