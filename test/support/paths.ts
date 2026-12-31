import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const build = `${root}.test-build`

// Everything the tests write, ignored by git. .output and .nuxt stay untouched: `pnpm dev` may be using them
export const paths = {
    root,
    build,
    nuxtBuild: `${build}/nuxt`,
    output: `${build}/output`,
    buildDatabase: `${build}/content.sqlite`,
    server: `${build}/output/server/index.mjs`,
    // Emptied before each run
    run: `${build}/run`,
    tlsKey: `${build}/run/smtp.key`,
    tlsCert: `${build}/run/smtp.crt`
}
