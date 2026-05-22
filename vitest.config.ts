import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    globals: true,
    alias: {
      '@/': path.resolve(__dirname, 'src/') + '/',
    },
    projects: [
      {
        test: {
          name: 'main',
          globals: true,
          environment: 'node',
          include: ['src/main/**/*.test.ts'],
          alias: {
            '@/': path.resolve(__dirname, 'src/') + '/',
          },
        },
      },
      {
        test: {
          name: 'renderer',
          globals: true,
          environment: 'jsdom',
          include: ['src/renderer/**/*.test.ts', 'src/renderer/**/*.test.tsx'],
          setupFiles: ['src/renderer/test-setup.ts'],
          alias: {
            '@/': path.resolve(__dirname, 'src/') + '/',
          },
        },
      },
      {
        test: {
          name: 'integration',
          globals: true,
          environment: 'node',
          include: ['tests/integration/**/*.test.ts'],
          alias: {
            '@/': path.resolve(__dirname, 'src/') + '/',
          },
        },
      },
    ],
  },
})
