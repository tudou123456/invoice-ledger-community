import { fileURLToPath } from 'node:url';
const dir = (p) => fileURLToPath(new URL(p, import.meta.url));
export default {
  resolve: { alias: { '@': dir('./src'), '@shared': dir('./shared') } },
  esbuild: { jsx: 'automatic' },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      onwarn(warning, warn) {
        if (
          warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
          warning.message.includes('use client') &&
          warning.id?.includes('/node_modules/')
        )
          return;
        warn(warning);
      },
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/echarts/') || id.includes('/node_modules/zrender/'))
            return 'charts';
          if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/'))
            return 'react';
        },
      },
    },
  },
};
