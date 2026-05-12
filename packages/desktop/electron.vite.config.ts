import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  main: {
    // Externalize npm deps + the native data-engine, but bundle SDK/runtime/block packages
    // so their TypeScript sources are compiled by Vite (blocks ship raw index.ts files).
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          '@blockwork/sdk',
          '@blockwork/runtime',
          '@blockwork/file-loader',
          '@blockwork/filter-transform',
          '@blockwork/sort',
          '@blockwork/statistics',
          '@blockwork/polars-parquet-load',
          '@blockwork/polars-filter',
          '@blockwork/polars-aggregate',
        ],
      }),
    ],
    build: {
      outDir: 'dist-electron',
      rollupOptions: {
        input: { main: resolve(__dirname, 'electron/main.ts') },
        external: ['@blockwork/data-engine'],
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'dist-electron',
      emptyOutDir: false,
      rollupOptions: {
        input: { preload: resolve(__dirname, 'electron/preload.ts') },
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src'),
    build: {
      outDir: resolve(__dirname, 'dist'),
      emptyOutDir: true,
      rollupOptions: {
        input: resolve(__dirname, 'src/index.html'),
      },
    },
    plugins: [vue()],
  },
})
