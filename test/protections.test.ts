import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { LOCALES, tags } from './support/html.ts'
import { startServer, type Server } from './support/server.ts'

let server: Server
beforeAll(async () => {
    server = await startServer()
})
afterAll(() => server.stop())

// Written in the header of the file, whose layout depends on its kind
function webpWidth(file: Buffer) {
    const kind = file.toString('latin1', 12, 16)
    if (kind === 'VP8X') return file.readUIntLE(24, 3) + 1
    if (kind === 'VP8L') return (file.readUInt16LE(21) & 0x3FFF) + 1
    return file.readUInt16LE(26) & 0x3FFF
}

const json = { 'content-type': 'application/json' }

describe('size of the requests', () => {
    // Sent by browsers without WebAssembly when the visitor changes the language
    const query = JSON.stringify({ sql: 'SELECT * FROM _content_seo WHERE ("path" = \'/en/seo\') ORDER BY stem ASC LIMIT 1' })

    test('the content queries of our pages are answered', async () => {
        const res = await server.request('/__nuxt_content/seo/query', { method: 'POST', headers: json, body: query })
        expect(res.status).toBe(200)
        expect(JSON.parse(res.text)).toEqual([expect.objectContaining({ path: '/en/seo' })])
    })

    test.each(['/', '/en', '/__nuxt_content/seo/query', '/api/contact/', '/api/_nuxt_icon/lucide.json', '/nothing-here'])('%s refuses a body over 1 kB', async (path) => {
        const res = await server.request(path, { method: 'POST', headers: json, body: query.padEnd(1_001) })
        expect(res.status).toBe(413)
        // A short answer: rendering the error page would cost more than the refusal
        expect(res.body.length).toBeLessThan(200)
    })

    test('a body of exactly 1 kB is accepted', async () => {
        const res = await server.request('/__nuxt_content/seo/query', { method: 'POST', headers: json, body: query.padEnd(1_000) })
        expect(res.status).toBe(200)
    })

    test('a body without a declared length is refused, even a small one', async () => {
        const res = await server.request('/__nuxt_content/seo/query', { method: 'POST', headers: json, body: query, chunked: true })
        expect(res.status).toBe(413)
    })
})

describe('images', () => {
    test('every image requested by the pages is served', async () => {
        const urls = new Set<string>()
        for (const { path } of LOCALES) {
            for (const image of tags((await server.request(path)).text, 'img')) {
                urls.add(image.src!)
                for (const candidate of (image.srcset ?? '').split(', ')) {
                    if (candidate) urls.add(candidate.trim().split(' ')[0]!)
                }
            }
        }
        // Several sizes for each logo and picture: far fewer would mean that the pages are not read correctly
        expect(urls.size).toBeGreaterThan(100)

        const failures: string[] = []
        for (const url of urls) {
            const res = await server.request(url)
            if (res.status !== 200 || res.headers['content-type'] !== 'image/webp') failures.push(`${res.status} ${url}`)
        }
        expect(failures).toEqual([])
    })

    test('an image stays in the caches for 30 days', async () => {
        const res = await server.request('/_ipx/f_webp&w_80/frontend.png')
        expect(res.headers['cache-control']).toContain('max-age=2592000')
    })

    test('no image is wider than 2048 pixels, whatever is asked for', async () => {
        const pictures = tags((await server.request('/en')).text, 'img')
            .map(image => /^\/_ipx\/[^/]*(\/projects\/.*)$/.exec(image.src!)?.[1])
            .filter(path => path !== undefined)
        const widths = await Promise.all(pictures.map(async (path) => {
            const res = await server.request(`/_ipx/f_webp&w_9999${path}`)
            expect(res.status).toBe(200)
            return webpWidth(res.body)
        }))
        // The largest originals are wider
        expect(Math.max(...widths)).toBe(2_048)
    })

    test.each([
        ['another format', '/_ipx/f_avif/frontend.png'],
        ['no transformation', '/_ipx/_/frontend.png'],
        ['an effect', '/_ipx/blur_50/frontend.png'],
        ['an effect after an allowed modifier', '/_ipx/f_webp&blur_50/frontend.png'],
        ['the other separator', '/_ipx/f_webp,blur_50/frontend.png'],
        ['forced enlargement', '/_ipx/f_webp&enlarge/frontend.png'],
        ['an encoded separator', '/_ipx/f_webp%26blur_50/frontend.png'],
        ['an encoded route', '/%5fipx/f_avif/frontend.png'],
        ['a parent folder', '/_ipx/f_webp/../f_avif/frontend.png'],
        ['an encoded parent folder', '/_ipx/f_webp/%2e%2e/f_avif/frontend.png'],
        ['a parent folder with an encoded slash', '/_ipx/f_webp/..%2ff_avif/frontend.png'],
        ['a parent folder with backslashes', '/_ipx/f_webp\\..\\f_avif\\frontend.png']
    ])('refused: %s', async (_, path) => {
        const res = await server.request(path)
        expect([400, 403]).toContain(res.status)
        expect(res.headers['content-type']).not.toMatch('image')
    })

    test.each([
        ['a file outside the images', '/_ipx/f_webp/%2e%2e%2f%2e%2e%2fserver%2findex.mjs'],
        ['another site', '/_ipx/f_webp/https://example.com/image.png']
    ])('refused: %s', async (_, path) => {
        const res = await server.request(path)
        expect(res.status).toBeGreaterThanOrEqual(400)
        expect(res.status).toBeLessThan(500)
    })
})

describe('security headers', () => {
    test.each([
        ['a page', '/en', 200],
        ['the error page', '/nothing-here', 404],
        ['a refused image', '/_ipx/f_avif/frontend.png', 400],
        ['a static file', '/favicon.svg', 200]
    ])('%s carries them', async (_, path, status) => {
        const res = await server.request(path, { headers: { accept: 'text/html' } })
        expect(res.status).toBe(status)
        expect(res.headers).toMatchObject({
            'x-content-type-options': 'nosniff',
            'x-frame-options': 'SAMEORIGIN',
            'referrer-policy': 'strict-origin-when-cross-origin'
        })
        const policy = String(res.headers['content-security-policy']).split(/; */)
        expect(policy).toEqual(expect.arrayContaining(["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'"]))
        expect(res.headers['content-security-policy-report-only']).toContain("default-src 'self'")
    })

    test('an image carries them, and may not load anything', async () => {
        const res = await server.request('/_ipx/f_webp&w_80/frontend.png')
        expect(res.status).toBe(200)
        expect(res.headers).toMatchObject({
            'x-content-type-options': 'nosniff',
            'x-frame-options': 'SAMEORIGIN',
            'content-security-policy': expect.stringContaining("default-src 'none'")
        })
    })

    test('an error of the contact form can be neither framed nor run', async () => {
        const res = await server.request('/api/contact', { method: 'POST' })
        expect(res.status).toBe(400)
        expect(res.headers).toMatchObject({
            'x-content-type-options': 'nosniff',
            'x-frame-options': expect.stringMatching(/^(DENY|SAMEORIGIN)$/)
        })
    })
})
