import { execFileSync, fork, spawnSync, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { element, LOCALES, tags } from '../support/html.ts'
import { request } from '../support/http.ts'

// Starts the production image, that `pnpm test:image` builds first
const IMAGE = 'sv-portfolio:test'
const SITE = `sv-portfolio-test-${process.pid}`
// Same image without any network, to go as far as the sending of a message without reaching Gmail
const OFFLINE = `${SITE}-offline`

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const logs = (container: string) => {
    const { stdout, stderr } = spawnSync('docker', ['logs', container], { encoding: 'utf8' })
    return stdout + stderr
}

let url: string
let cleaner: ChildProcess

beforeAll(async () => {
    cleaner = fork(fileURLToPath(new URL('./remove-containers.ts', import.meta.url)), [SITE, OFFLINE], { detached: true })
    const mail = ['--env', 'NUXT_MAIL_USER=sender@example.com', '--env', 'NUXT_MAIL_PASS=not-a-password', '--env', 'NUXT_MAIL_TARGET=owner@example.com']
    docker('run', '--detach', '--name', SITE, '--publish', '127.0.0.1::8081', ...mail, IMAGE)
    docker('run', '--detach', '--name', OFFLINE, '--network', 'none', ...mail, IMAGE)
    url = `http://${docker('port', SITE, '8081')}`

    const deadline = Date.now() + 60_000
    while (!await request(url, '/favicon.svg').then(res => res.status === 200, () => false)) {
        if (docker('inspect', '--format', '{{.State.Running}}', SITE) !== 'true' || Date.now() > deadline) {
            throw new Error(`The image does not answer:\n${logs(SITE)}`)
        }
        await new Promise(resolve => setTimeout(resolve, 200))
    }
})

afterAll(async () => {
    cleaner.disconnect()
    await once(cleaner, 'exit')
})

test.each(LOCALES)('the page $path answers in its language', async ({ path, lang }) => {
    const res = await request(url, path)
    expect(res.status).toBe(200)
    expect(tags(res.text, 'html')[0]).toMatchObject({ lang })
    expect(element(res.text, 'h1')).not.toBe('')
})

test('an unknown page gets the error page', async () => {
    const res = await request(url, '/en/nothing-here', { headers: { accept: 'text/html' } })
    expect(res.status).toBe(404)
    expect(element(res.text, 'title')).toMatch(/^404 - ./)
})

test('the images are resized', async () => {
    const res = await request(url, '/_ipx/f_webp&w_80/frontend.png')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('image/webp')
})

test('the contact form refuses an empty message', async () => {
    const res = await request(url, '/api/contact', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(res.status).toBe(400)
})

test('the contact form reaches the sending of the message', async () => {
    const script = `fetch('http://127.0.0.1:8081/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ from: 'Ada', replyTo: 'ada@example.com', subject: 'Hello', text: 'Hello' })
    }).then(res => console.log(res.status))`
    await expect.poll(() => spawnSync('docker', ['exec', OFFLINE, 'node', '-e', script], { encoding: 'utf8' }).stdout.trim(), { timeout: 30_000, interval: 500 }).toBe('500')
    // Without the mail settings or Nodemailer, the server would stop before this line
    expect(logs(OFFLINE)).toMatch(/Failed to send email via Nodemailer: E[A-Z]+/)
})

test('the server runs as the node user, and only holds what it needs', () => {
    expect(docker('exec', SITE, 'id', '-un')).toBe('node')
    const packages = docker('exec', SITE, 'ls', '/app/server/node_modules').split('\n')
    expect(packages).toContain('nodemailer')
    expect(packages.filter(name => /vitest|playwright|postal-mime/.test(name))).toEqual([])
    expect(docker('exec', SITE, 'ls', '-A', '/app').split('\n').sort()).toEqual(['nitro.json', 'public', 'server'])
})
