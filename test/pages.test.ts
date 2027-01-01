import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { element, languageOf, LOCALES, markup, tags, text } from './support/html.ts'
import { mailSettings, startServer, type Server } from './support/server.ts'

const SITE = 'https://sebastien-villebrun.com'
const html = { accept: 'text/html' }

let server: Server
beforeAll(async () => {
    server = await startServer()
})
afterAll(() => server.stop())

describe.each(LOCALES)('the page $path', ({ code, path, lang }) => {
    test('answers in its language, with all its sections', async () => {
        const res = await server.request(path)
        expect(res.status).toBe(200)
        expect(res.headers['content-type']).toMatch('text/html')
        expect(tags(res.text, 'html')[0]).toMatchObject({ lang })
        expect(languageOf(text(res.text))).toBe(code)
        expect(element(res.text, 'title')).not.toBe('')
        const sections = tags(markup(res.text), 'div').map(div => div.id).filter(id => ['about', 'projects', 'contact'].includes(id!))
        expect(sections).toEqual(['about', 'projects', 'contact'])
        expect(tags(markup(res.text), 'textarea')).toHaveLength(1)
    })

    test('gives search engines its own address and those of its translations', async () => {
        const res = await server.request(path)
        const links = tags(res.text, 'link')
        const canonical = links.filter(link => link.rel === 'canonical').map(link => new URL(link.href!).href)
        expect(canonical).toEqual([new URL(path, SITE).href])

        const alternates = links.filter(link => link.rel === 'alternate' && link.hreflang)
        expect(Object.fromEntries(alternates.map(link => [link.hreflang, new URL(link.href!).href]))).toEqual({
            'fr': `${SITE}/`,
            'en': `${SITE}/en`,
            'es': `${SITE}/es`,
            'x-default': `${SITE}/`
        })

        const metas = tags(res.text, 'meta')
        const property = (name: string) => metas.find(meta => meta.property === name)?.content ?? ''
        expect(new URL(property('og:url')).href).toBe(canonical[0])
        expect(property('og:title')).not.toBe('')
        expect(new URL(property('og:image')).origin).toBe(SITE)
        expect(languageOf(metas.find(meta => meta.name === 'description')?.content ?? '')).toBe(code)
        expect(metas.filter(meta => meta.content?.includes('noindex'))).toEqual([])
    })

    test('loads scripts and styles that exist', async () => {
        const res = await server.request(path)
        const files = [
            ...tags(res.text, 'script').map(script => script.src),
            ...tags(res.text, 'link').filter(link => link.rel === 'stylesheet').map(link => link.href)
        ].filter(file => file !== undefined)
        expect(files.length).toBeGreaterThan(0)
        for (const file of files) expect((await server.request(file)).status, file).toBe(200)
    })

    test('keeps the email address out of its elements', async () => {
        // The form shows an example address
        const elements = markup((await server.request(path)).text).replace(/placeholder="[^"]*"/g, '')
        expect(elements.match(/mailto:|[\w.-]+@[\w-]+\.[a-z]{2,}/gi)).toBeNull()
    })

    test('never holds the mail settings of the server', async () => {
        const res = await server.request(path)
        expect(Object.values(mailSettings).filter(value => res.text.includes(value))).toEqual([])
    })
})

describe('translations', () => {
    // Paths of the filled fields, without the values nor the number of items in the lists
    function filledFields(value: unknown, path = ''): string[] {
        if (Array.isArray(value)) return [...new Set(value.flatMap(item => filledFields(item, `${path}[]`)))]
        if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => filledFields(item, `${path}.${key}`))
        return value === null || value === '' ? [] : [path]
    }

    async function fieldsOf(collection: string, code: string) {
        const path = collection === 'index' ? `/${code}` : `/${code}/${collection}`
        const sql = `SELECT * FROM _content_${collection} WHERE ("path" = '${path}') ORDER BY stem ASC`
        const res = await server.request(`/__nuxt_content/${collection}/query`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sql })
        })
        const [document] = JSON.parse(res.text)
        // The content of about_me is free text
        return filledFields({ ...document, body: undefined, meta: undefined }).sort()
    }

    const expectSameFields = async (collection: string) => {
        const french = await fieldsOf(collection, 'fr')
        expect(french.length).toBeGreaterThan(0)
        expect(await fieldsOf(collection, 'en')).toEqual(french)
        expect(await fieldsOf(collection, 'es')).toEqual(french)
    }

    // A field missing in one language leaves a hole in the page, without any error
    test.each(['index', 'header', 'footer', 'seo', 'error', 'about_me'])('%s fills the same fields in every language', expectSameFields)

    // When @nuxt/content can't convert the schema of a collection, it only logs an error and drops its fields
    test.each([
        { collection: 'header', fields: ['.language_label', '.links[].label', '.links[].to'] },
        { collection: 'index', fields: ['.hero.title', '.about.title', '.projects.items[].title', '.contact.form.submit.label', '.contact.email_button.icon', '.contact.linkedin_button.icon', '.contact.github_button.icon'] },
        { collection: 'footer', fields: ['.nav_links[].to', '.social_media_links[].to', '.social_media_links[].icon', '.contact.email', '.copyright'] }
    ])('$collection keeps the fields of its schema', async ({ collection, fields }) => {
        expect(await fieldsOf(collection, 'fr')).toEqual(expect.arrayContaining(fields))
    })
})

describe('choice of the language', () => {
    test('the home page follows the language of the browser', async () => {
        const res = await server.request('/', { headers: { 'accept-language': 'es-MX,es;q=0.9' } })
        expect(res.status).toBe(302)
        expect(res.headers.location).toBe('/es')
    })

    test('the home page prefers the language chosen earlier', async () => {
        const headers = { 'accept-language': 'es', 'cookie': 'i18n_redirected=en' }
        expect((await server.request('/', { headers })).headers.location).toBe('/en')
    })

    test('a language asked for in the address is kept', async () => {
        const headers = { 'accept-language': 'es', 'cookie': 'i18n_redirected=es' }
        expect((await server.request('/en', { headers })).status).toBe(200)
    })

    test.each(['/fr', '/fr/', '/fr/projects/old'])('%s permanently redirects to /', async (path) => {
        const res = await server.request(path)
        expect(res.status).toBe(301)
        expect(res.headers.location).toBe('/')
    })
})

describe('host name', () => {
    test('another name redirects to the same page of the official one', async () => {
        const res = await server.request('/en?a=1', { headers: { host: 'www.sebastien-villebrun.com' } })
        expect(res.status).toBe(301)
        expect(res.headers.location).toBe(`${SITE}/en?a=1`)
    })

    test('the official name serves the page', async () => {
        const res = await server.request('/en', { headers: { host: 'sebastien-villebrun.com' } })
        expect(res.status).toBe(200)
    })
})

describe('error page', () => {
    test.each([
        { path: '/nothing-here', code: 'fr', lang: 'fr-FR' },
        { path: '/en/nothing-here', code: 'en', lang: 'en-US' },
        { path: '/es/nothing-here', code: 'es', lang: 'es-ES' }
    ])('$path answers 404 in the language of its address', async ({ path, lang }) => {
        const res = await server.request(path, { headers: html })
        expect(res.status).toBe(404)
        expect(tags(res.text, 'html')[0]).toMatchObject({ lang })
        expect(element(res.text, 'title')).toMatch(/^404 - ./)
        expect(tags(markup(res.text), 'header')).not.toHaveLength(0)
    })

    test('its text is translated', async () => {
        const titles = await Promise.all(['/x', '/en/x', '/es/x'].map(async path =>
            element((await server.request(path, { headers: html })).text, 'title')))
        expect(new Set(titles).size).toBe(3)
    })

    test('it does not show the files of the server', async () => {
        for (const headers of [html, { accept: 'application/json' }]) {
            expect((await server.request('/nothing-here', { headers })).text.match(/node_modules|\.mjs:\d/)).toBeNull()
        }
    })
})

describe('search engines', () => {
    const locations = (xml: string) => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url!)

    test('robots.txt allows the site and gives the sitemap', async () => {
        const res = await server.request('/robots.txt')
        expect(res.status).toBe(200)
        expect(res.text).not.toMatch(/^Disallow: *\/ *$/m)
        expect(res.text).toMatch(new RegExp(`^Sitemap: ${SITE}/sitemap`, 'm'))
    })

    test('the sitemap lists the three pages, and only them', async () => {
        const entry = await server.request('/sitemap.xml')
        const index = entry.headers.location ? await server.request(entry.headers.location) : entry
        expect(index.status).toBe(200)

        const pages: string[] = []
        for (const sitemap of locations(index.text)) {
            const res = await server.request(new URL(sitemap).pathname)
            expect(res.status).toBe(200)
            pages.push(...locations(res.text))
        }
        expect(pages.map(url => new URL(url).href).sort()).toEqual([`${SITE}/`, `${SITE}/en`, `${SITE}/es`])
    })
})

// @nuxtjs/seo publishes them by default, see nuxt.config.ts
test.each(['/llms.txt', '/llms-full.txt', '/en.md'])('%s is not published', async (path) => {
    expect((await server.request(path)).status).toBe(404)
})

test('the favicon is served', async () => {
    const res = await server.request('/favicon.svg')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('image/svg+xml')
})

test('the icons are served from the installed collections', async () => {
    for (const [collection, icon] of [['lucide', 'mail'], ['tabler', 'brand-github']]) {
        const res = await server.request(`/api/_nuxt_icon/${collection}.json?icons=${icon}`)
        expect(res.status).toBe(200)
        expect(JSON.parse(res.text).icons).toHaveProperty(icon!)
    }
})

test('an icon that is not installed is not requested from another site', async () => {
    const res = await server.request('/api/_nuxt_icon/not-installed.json?icons=home')
    expect(res.status).toBe(404)
})
