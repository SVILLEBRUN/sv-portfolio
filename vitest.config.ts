import { defineConfig } from 'vitest/config'

export default defineConfig({
    test: {
        include: ['test/*.test.ts'],
        // Separate processes, which stop with the run even when it is killed
        pool: 'forks',
        globalSetup: 'test/support/global-setup.ts',
        setupFiles: 'test/support/setup.ts',
        testTimeout: 30_000,
        hookTimeout: 60_000
    }
})
