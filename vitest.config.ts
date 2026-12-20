import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    allowOnly: false,
    // Keep normal CLI diagnostics unless the caller requests a JSON stream.
    reporters: process.argv.includes('--reporter=json')
      ? [['json', { stdout: true }]]
      : ['default'],
  },
})
