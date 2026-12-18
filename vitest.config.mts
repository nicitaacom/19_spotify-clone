import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  // Tests must not load the application's private environment files.
  envDir: fileURLToPath(new URL('./tests/fixtures', import.meta.url)),
  resolve: { alias: {
    '@': fileURLToPath(new URL('.', import.meta.url)),
    'server-only': fileURLToPath(new URL('./node_modules/next/dist/compiled/server-only/empty.js', import.meta.url)),
  } },
  test: { environment: 'jsdom', include: ['tests/vitest/**/*.test.{ts,tsx}'] },
})
