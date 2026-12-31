import dns from 'node:dns/promises'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { takeBlocked } from './support/blocked.ts'
import { startServer, type Server } from './support/server.ts'

// Without this guard, a test could reach the real site, Gmail or any other service without anyone noticing.
// takeBlocked() also empties the list: a test that doesn't call it fails when something was blocked.
let server: Server
beforeAll(async () => {
    server = await startServer()
})
afterAll(() => server.stop())

test('a test cannot leave this machine', async () => {
    await expect(fetch('https://sebastien-villebrun.com')).rejects.toThrow()
    await expect(dns.resolve4('smtp.gmail.com')).rejects.toThrow()
    expect(await takeBlocked()).toEqual(['sebastien-villebrun.com:443', 'DNS smtp.gmail.com'])
})

test('a connection attempted by the server is reported, even though the server hides the error', async () => {
    // This server has no fake Gmail, so the message goes towards the real one
    const res = await server.request('/api/contact', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ from: 'Ada', replyTo: 'ada@example.com', subject: 'Hello', text: 'Hello' })
    })
    expect(res.status).toBe(500)
    const targets = await takeBlocked()
    expect(targets.length).toBeGreaterThan(0)
    expect(new Set(targets)).toEqual(new Set(['DNS smtp.gmail.com']))
})
