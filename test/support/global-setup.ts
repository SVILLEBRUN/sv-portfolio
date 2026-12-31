import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { paths } from './paths.ts'

export default async function setup() {
    rmSync(paths.run, { recursive: true, force: true })
    mkdirSync(paths.run, { recursive: true })

    // Certificate of the fake Gmail, made for each run so that no private key is committed
    execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
        '-subj', '/CN=smtp.gmail.com', '-addext', 'subjectAltName=DNS:smtp.gmail.com',
        '-keyout', paths.tlsKey, '-out', paths.tlsCert
    ], { stdio: 'pipe' })

    // Always build: a leftover build would test yesterday's code
    let logs = ''
    const build = fork(fileURLToPath(new URL('./build.ts', import.meta.url)), {
        cwd: paths.root,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    })
    build.stdout!.on('data', chunk => logs += chunk)
    build.stderr!.on('data', chunk => logs += chunk)
    const [code] = await once(build, 'exit')
    if (code !== 0) throw new Error(`The build failed:\n${logs}`)
}
