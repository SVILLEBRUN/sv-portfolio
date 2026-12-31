// Builds the application like `nuxt build`, which can't be used here: it empties .nuxt, refuses to run next to
// `pnpm dev`, and copies the mail settings of .env into the build.
import { build, loadNuxt } from 'nuxt'
import { guardNetwork } from './network-guard.ts'
import { paths } from './paths.ts'

// Stop with the test run, even when it is killed
process.on('disconnect', () => process.exit(1))

// @nuxt/fonts downloads the font files at build time, as in every build. Nothing else may leave this machine
guardNetwork({
    allow: ['fonts.google.com', 'fonts.googleapis.com', 'fonts.gstatic.com'],
    onBlocked: (target) => {
        console.error(`Outgoing connection during the build: ${target}`)
        process.exitCode = 1
    }
})

for (const name of ['NUXT_MAIL_USER', 'NUXT_MAIL_PASS', 'NUXT_MAIL_TARGET']) delete process.env[name]

const nuxt = await loadNuxt({
    cwd: paths.root,
    dotenv: false,
    envName: 'production',
    overrides: {
        dev: false,
        buildDir: paths.nuxtBuild,
        telemetry: { enabled: false },
        nitro: { output: { dir: paths.output } },
        content: { _localDatabase: { type: 'sqlite', filename: paths.buildDatabase } }
    }
} as Parameters<typeof loadNuxt>[0])
await build(nuxt)
await nuxt.close()
process.exit()
