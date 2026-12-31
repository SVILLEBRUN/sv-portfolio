import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startGmail } from './support/gmail.ts'
import { mailSettings, startServer, type Server } from './support/server.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const message = {
    from: 'Portfolio - Ada Lovelace',
    replyTo: 'ada@example.com',
    subject: 'A project',
    text: 'Hello,\n\nCan we talk about it?'
}

let gmail: Awaited<ReturnType<typeof startGmail>>
let server: Server

beforeAll(async () => {
    gmail = await startGmail()
})
afterAll(() => gmail.stop())

// The counters live in the memory of the server: each test gets a new one
beforeEach(async () => {
    gmail.mails.length = 0
    gmail.refuseMessages(false)
    server = await startServer({ gmail })
})
afterEach(() => server.stop())

const post = (body: unknown, visitor?: string, options = {}) => server.request('/api/contact', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(visitor && { 'cf-connecting-ip': visitor }) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    ...options
})
const send = async (visitor?: string) => (await post(message, visitor)).status

// Sends `count` messages, each from another visitor
let lastVisitor = 0
async function sendFromMany(count: number) {
    const statuses: number[] = []
    for (let i = 0; i < count; i++) {
        lastVisitor++
        statuses.push(await send(`10.0.${lastVisitor >> 8}.${lastVisitor & 255}`))
    }
    return statuses
}
const all = (count: number, status: number) => Array(count).fill(status)

describe('an accepted message', () => {
    test('reaches the owner, who can answer the visitor', async () => {
        const res = await post(message)
        expect(res.status).toBe(200)
        expect(JSON.parse(res.text)).toEqual({ success: true })

        expect(gmail.mails).toHaveLength(1)
        const { login, envelope, content } = gmail.mails[0]!
        expect(login).toBe('sender@example.com:not-a-password')
        expect(envelope.to).toEqual(['owner@example.com'])
        expect(content.from).toMatchObject({ name: 'Portfolio - Ada Lovelace', address: 'ada@example.com' })
        expect(content.to).toMatchObject([{ address: 'owner@example.com' }])
        expect(content.replyTo).toMatchObject([{ address: 'ada@example.com' }])
        expect(content.subject).toBe('A project')
        expect(content.text!.replaceAll('\r\n', '\n').trim()).toBe('Hello,\n\nCan we talk about it?')
    })

    test.each([
        'Ada @ Home',
        'Ada "Countess" Lovelace',
        'Ada (Paris), and Zoé',
        'Mallory <mallory@example.org>',
        "Zoë O'Neill \\ 日本"
    ])('keeps the name %s in one piece', async (from) => {
        expect((await post({ ...message, from })).status).toBe(200)
        expect(gmail.mails[0]!.envelope.to).toEqual(['owner@example.com'])
        expect(gmail.mails[0]!.content.from).toMatchObject({ name: from, address: 'ada@example.com' })
    })

    test('keeps accents and long texts', async () => {
        const text = 'Où ça ? '.repeat(3_000)
        expect((await post({ ...message, subject: 'Été à Nîmes', text })).status).toBe(200)
        expect(gmail.mails[0]!.content.subject).toBe('Été à Nîmes')
        expect(gmail.mails[0]!.content.text!.trim()).toBe(text.trim())
    })

    test('ignores the fields that the form does not have', async () => {
        const extra = {
            to: 'other@example.org',
            cc: 'other@example.org',
            bcc: 'other@example.org',
            html: '<b>other</b>',
            headers: { Bcc: 'other@example.org' },
            attachments: [{ path: '/etc/hosts' }]
        }
        expect((await post({ ...message, ...extra })).status).toBe(200)
        const { envelope, content } = gmail.mails[0]!
        expect(envelope.to).toEqual(['owner@example.com'])
        expect(content).toMatchObject({ attachments: [] })
        expect(content.html).toBeUndefined()
        expect(JSON.stringify(content)).not.toContain('other')
    })

    test('leaves neither address nor text in the logs', async () => {
        await post(message)
        expect(server.logs()).toContain('[API/Contact]')
        expect(server.logs()).not.toMatch(/ada|lovelace|example\.com|a project|talk about/i)
    })
})

describe('a refused message', () => {
    // The longest address accepted: 254 characters
    const address = (length: number) => {
        const domain = `${'d'.repeat(60)}.${'d'.repeat(60)}.${'d'.repeat(60)}.com`
        return `${'a'.repeat(length - domain.length - 1)}@${domain}`
    }

    test('the longest fields are accepted', async () => {
        const res = await post({ from: 'f'.repeat(500), replyTo: address(254), subject: 's'.repeat(300), text: 't'.repeat(25_000) })
        expect(res.status).toBe(200)
        expect(gmail.mails).toHaveLength(1)
    })

    const withoutField = (field: keyof typeof message) => Object.fromEntries(Object.entries(message).filter(([key]) => key !== field))
    const fields = Object.keys(message) as (keyof typeof message)[]

    test.each([
        ...fields.map(field => [`${field} is missing`, withoutField(field)]),
        ...fields.map(field => [`${field} is empty`, { ...message, [field]: '' }]),
        ...fields.map(field => [`${field} is a file`, { ...message, [field]: { path: '/etc/hosts' } }]),
        ...fields.map(field => [`${field} is an address to read`, { ...message, [field]: { href: 'http://127.0.0.1/' } }]),
        ...fields.map(field => [`${field} is a raw message`, { ...message, [field]: { raw: 'Bcc: other@example.org' } }]),
        ...fields.map(field => [`${field} is a list`, { ...message, [field]: [message[field]] }]),
        ['from is too long', { ...message, from: 'f'.repeat(501) }],
        ['replyTo is too long', { ...message, replyTo: address(255) }],
        ['subject is too long', { ...message, subject: 's'.repeat(301) }],
        ['text is too long', { ...message, text: 't'.repeat(25_001) }],
        ['from holds a line break', { ...message, from: 'Ada\r\nBcc: other@example.org' }],
        ['from holds a null character', { ...message, from: 'Ada\0' }],
        ['subject holds a line break', { ...message, subject: 'Hello\nBcc: other@example.org' }],
        ['subject holds an escape character', { ...message, subject: 'Hello \x1B[2J' }],
        ['subject holds a C1 control character', { ...message, subject: 'Hello \x85' }],
        ['replyTo is not an address', { ...message, replyTo: 'ada' }],
        ['replyTo holds two addresses', { ...message, replyTo: 'ada@example.com, other@example.org' }],
        ['replyTo holds a line break', { ...message, replyTo: 'ada@example.com\r\nBcc: other@example.org' }],
        ['the body is a list', [message]],
        ['the body is not JSON', '{"from":']
    ] as [string, unknown][])('%s', async (_, body) => {
        const res = await post(body)
        expect(res.status).toBe(400)
        expect(gmail.mails).toEqual([])
    })

    test('does not count against the visitor', async () => {
        for (let i = 0; i < 6; i++) expect((await post({ ...message, subject: '' })).status).toBe(400)
        expect(await send()).toBe(200)
    })

    test('over 100 kB, whatever it holds', async () => {
        const body = JSON.stringify(message)
        expect((await post(body.padEnd(100_001))).status).toBe(413)
        expect(gmail.mails).toEqual([])
        expect((await post(body.padEnd(100_000))).status).toBe(200)
    })

    test('without a declared length', async () => {
        expect((await post(message, undefined, { chunked: true })).status).toBe(413)
        expect(gmail.mails).toEqual([])
    })

    test('sent with another method', async () => {
        const res = await post(message, undefined, { method: 'PUT' })
        expect([404, 405]).toContain(res.status)
        expect(gmail.mails).toEqual([])
    })
})

describe('limits', () => {
    test('a visitor sends 5 messages per hour, without blocking the others', async () => {
        for (let i = 0; i < 5; i++) expect(await send('203.0.113.1')).toBe(200)
        expect(await send('203.0.113.1')).toBe(429)
        expect(gmail.mails).toHaveLength(5)
        expect(await send('203.0.113.2')).toBe(200)

        await server.advanceClock(HOUR - 1)
        expect(await send('203.0.113.1')).toBe(429)
        await server.advanceClock(1)
        expect(await send('203.0.113.1')).toBe(200)
    })

    test('a visitor without a Cloudflare header is known by the address of the connection', async () => {
        for (let i = 0; i < 5; i++) expect(await send()).toBe(200)
        expect(await send()).toBe(429)
        expect(await send('127.0.0.1')).toBe(429)
    })

    // The visitor writes this header freely: trusting it would give a new quota to each invented address
    test.each([
        ['with the Cloudflare header', { 'cf-connecting-ip': '203.0.113.1' }],
        ['without it', {}]
    ])('X-Forwarded-For does not make another visitor, %s', async (_, headers) => {
        const sendAs = async (forwarded: string) => (await post(message, undefined, {
            headers: { 'content-type': 'application/json', ...headers, 'x-forwarded-for': forwarded }
        })).status
        for (let i = 1; i <= 5; i++) expect(await sendAs(`198.51.100.${i}`)).toBe(200)
        expect(await sendAs('198.51.100.6')).toBe(429)
        expect(gmail.mails).toHaveLength(5)
    })

    test('the addresses of one IPv6 network count as one visitor', async () => {
        for (const ip of ['2001:db8:0:1::1', '2001:db8:0:1::2', '2001:0DB8:0000:0001:0000:0000:0000:0003', '2001:db8:0:1:a:b:c:d', '2001:db8:0:1:ffff::']) {
            expect(await send(ip)).toBe(200)
        }
        expect(await send('2001:db8:0:1:1234:5678:9abc:def0')).toBe(429)
        expect(await send('2001:db8:0:2::1')).toBe(200)
    })

    test('an IPv6 network is recognized when its zeros are left out', async () => {
        for (const ip of ['2001:db8::1', '2001:db8::2:0:0:1', '2001:db8:0:0:3::', '2001:db8::4:5:6:7', '2001:db8:0:0:0:0:0:8']) {
            expect(await send(ip)).toBe(200)
        }
        expect(await send('2001:db8::9')).toBe(429)
        expect(await send('2001:db8:9::')).toBe(200)
    })

    test('an IPv4 address written as IPv6 is the same visitor, and not a whole network', async () => {
        for (let i = 0; i < 5; i++) expect(await send('203.0.113.1')).toBe(200)
        expect(await send('::ffff:203.0.113.1')).toBe(429)
        expect(await send('::ffff:203.0.113.2')).toBe(200)
    })

    test('30 messages per hour in total', async () => {
        expect(await sendFromMany(30)).toEqual(all(30, 200))
        expect(await sendFromMany(2)).toEqual([429, 429])
        expect(gmail.mails).toHaveLength(30)

        await server.advanceClock(HOUR - 1)
        expect(await sendFromMany(1)).toEqual([429])
        await server.advanceClock(1)
        expect(await sendFromMany(1)).toEqual([200])
    })

    test('100 messages per day in total', async () => {
        for (let hour = 0; hour < 3; hour++) {
            expect(await sendFromMany(30)).toEqual(all(30, 200))
            await server.advanceClock(HOUR)
        }
        expect(await sendFromMany(11)).toEqual([...all(10, 200), 429])
        expect(gmail.mails).toHaveLength(100)

        // Three hours have passed
        await server.advanceClock(21 * HOUR - 1)
        expect(await sendFromMany(1)).toEqual([429])
        await server.advanceClock(1)
        expect(await sendFromMany(1)).toEqual([200])
    })
})

describe('when Gmail refuses the message', () => {
    test('the visitor gets an error, without its details', async () => {
        gmail.refuseMessages(true)
        const res = await post(message)
        expect(res.status).toBe(500)
        expect(res.text).not.toMatch(/550|smtp|gmail|node_modules|sender@/i)
        expect(gmail.mails).toEqual([])
    })

    test('the logs give the kind of error, without address nor text', async () => {
        gmail.refuseMessages(true)
        await post(message)
        expect(server.logs()).toContain('EENVELOPE')
        expect(server.logs()).not.toMatch(/ada|lovelace|example\.com|a project|talk about/i)
    })

    test('the attempt still counts against the visitor', async () => {
        gmail.refuseMessages(true)
        for (let i = 0; i < 5; i++) expect(await send('203.0.113.1')).toBe(500)
        gmail.refuseMessages(false)
        expect(await send('203.0.113.1')).toBe(429)
        expect(await send('203.0.113.2')).toBe(200)
    })

    test('the attempt does not use up the hourly and daily totals', async () => {
        for (let hour = 0; hour < 3; hour++) {
            gmail.refuseMessages(true)
            expect(await sendFromMany(10)).toEqual(all(10, 500))
            gmail.refuseMessages(false)
            expect(await sendFromMany(31)).toEqual([...all(30, 200), 429])
            await server.advanceClock(HOUR)
        }
        expect(await sendFromMany(11)).toEqual([...all(10, 200), 429])
    })
})

test.each(Object.keys(mailSettings))('without %s, the form answers an error without calling Gmail', async (name) => {
    const before = gmail.connections()
    await server.stop()
    server = await startServer({ gmail, env: { ...mailSettings, [name]: '' } })
    expect(await send()).toBe(500)
    expect(gmail.connections()).toBe(before)
})
