import { defineConfig } from 'vitest/config'

export default defineConfig({
    test: {
        include: ['test/image/*.test.ts'],
        pool: 'forks',
        setupFiles: 'test/support/setup.ts',
        testTimeout: 60_000,
        hookTimeout: 120_000
    }
})
