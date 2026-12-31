import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { recordBlocked, runningServers } from './blocked.ts'
import { request, type RequestOptions } from './http.ts'
import { paths } from './paths.ts'

const PRELOAD = fileURLToPath(new URL('./server-preload.ts', import.meta.url))

// Tuesday, far from midnight, from a change of month and from daylight saving time
export const NOW = Date.UTC(2026, 2, 10, 12)

export const mailSettings = {
    NUXT_MAIL_USER: 'sender@example.com',
    NUXT_MAIL_PASS: 'not-a-password',
    NUXT_MAIL_TARGET: 'owner@example.com'
}

export type Server = Awaited<ReturnType<typeof startServer>>

// Starts the built application in its own process, with its own content database and empty counters
export async function startServer({ gmail, env = mailSettings }: { gmail?: { port: number }, env?: Record<string, string> } = {}) {
    let now = NOW
    let logs = ''

    // Nothing of the developer's environment, which may hold the real mail settings
    const child = fork(paths.server, {
        execArgv: ['--import', PRELOAD],
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        env: {
            PATH: process.env.PATH,
            NODE_ENV: 'production',
            NODE_EXTRA_CA_CERTS: paths.tlsCert,
            NUXT_CONTENT_DATABASE_FILENAME: `${mkdtempSync(`${paths.run}/server-`)}/contents.sqlite`,
            TEST_NOW: String(now),
            TEST_SMTP_PORT: gmail ? String(gmail.port) : '',
            ...env
        }
    })
    child.stdout!.on('data', chunk => logs += chunk)
    child.stderr!.on('data', chunk => logs += chunk)

    const exited = once(child, 'exit')
    const port = await new Promise<number>((resolve, reject) => {
        child.on('message', (message: { type: string, port: number, target: string }) => {
            if (message.type === 'listening') resolve(message.port)
            if (message.type === 'blocked') recordBlocked(message.target)
        })
        exited.then(([code]) => reject(new Error(`The server stopped at startup (code ${code}):\n${logs}`)))
    })
    const url = `http://127.0.0.1:${port}`

    // Sets the clock of the server, and waits until it has reported its blocked connections
    async function synchronize() {
        const { promise, resolve } = Promise.withResolvers<void>()
        const onMessage = (message: { type: string }) => {
            if (message.type === 'synchronized') resolve()
        }
        child.on('message', onMessage)
        child.send({ now })
        await Promise.race([promise, exited])
        child.off('message', onMessage)
    }
    runningServers.add(synchronize)

    return {
        url,
        logs: () => logs,
        request: (path: string, options?: RequestOptions) => request(url, path, options),
        async advanceClock(ms: number) {
            now += ms
            await synchronize()
        },
        async stop() {
            await synchronize()
            runningServers.delete(synchronize)
            child.kill('SIGKILL')
            await exited
        }
    }
}
