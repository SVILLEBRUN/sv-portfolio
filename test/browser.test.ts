import type { Browser, Page } from 'playwright'
import { expect as expectPage } from 'playwright/test'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { openTab, startBrowser } from './support/browser.ts'
import { startGmail } from './support/gmail.ts'
import { languageOf, LOCALES } from './support/html.ts'
import { startServer, type Server } from './support/server.ts'

const DRAFT_KEY = 'contact_form_draft'

let browser: Browser
let gmail: Awaited<ReturnType<typeof startGmail>>
let server: Server
let tab: Awaited<ReturnType<typeof openTab>>
let page: Page

beforeAll(async () => {
    [browser, gmail] = await Promise.all([startBrowser(), startGmail()])
})
afterAll(() => Promise.all([browser.close(), gmail.stop()]))

beforeEach(async () => {
    gmail.mails.length = 0
    gmail.refuseMessages(false)
    server = await startServer({ gmail })
    tab = await openTab(browser, server.url)
    page = tab.page
})
afterEach(async () => {
    await tab.context.close()
    await server.stop()
})

// The page is usable once Vue has taken over the HTML of the server: the elements only made in the browser appear
async function open(path: string) {
    await page.goto(path)
    await page.locator('a[href^="mailto:"]').first().waitFor({ state: 'attached' })
}

const form = () => page.locator('form')
const field = (name: string) => form().locator(`[name="${name}"]`)
const submit = () => form().locator('button[type="submit"]').click()
const draft = () => page.evaluate(key => sessionStorage.getItem(key), DRAFT_KEY)
// The offer to restore a draft is the only thing in the form with buttons that don't submit it
const restoreButton = () => form().locator('button[type="button"]').first()
const closeButton = () => form().locator('button[type="button"]').last()

async function fillForm() {
    await field('fullname').fill('Ada Lovelace')
    await field('email').fill('ada@example.com')
    await field('subject').fill('A project')
    await field('message').fill('Can we talk about it?')
}

const contactResponse = () => page.waitForResponse(response => new URL(response.url()).pathname === '/api/contact')

async function failToSend() {
    gmail.refuseMessages(true)
    await fillForm()
    const [response] = await Promise.all([contactResponse(), submit()])
    expect(response.status()).toBe(500)
    await expect.poll(draft).not.toBeNull()
    gmail.refuseMessages(false)
}

const notification = () => page.getByRole('region', { name: /notifications/i }).getByRole('listitem').last()

const values = async () => {
    const names = ['fullname', 'email', 'subject', 'message']
    return Object.fromEntries(await Promise.all(names.map(async name => [name, await field(name).inputValue()])))
}

describe.each(LOCALES)('the page $path', ({ path, lang }) => {
    // The home page follows the language of the browser
    beforeEach(async () => {
        await tab.context.close()
        tab = await openTab(browser, server.url, { locale: lang })
        page = tab.page
    })

    test('starts in the browser without any error, and shows all its images', async () => {
        await open(path)
        const images = page.locator('main img:visible')
        expect(await images.count()).toBeGreaterThan(20)
        // They only load once they are close to the screen
        for (const image of await images.all()) await image.evaluate(element => element.scrollIntoView())
        await expect.poll(() => images.evaluateAll(elements => (elements as HTMLImageElement[])
            .filter(image => !image.complete || !image.naturalWidth).map(image => image.src)), { timeout: 15_000 }).toEqual([])
        expect(tab.problems).toEqual([])
        expect(tab.failedRequests).toEqual([])
    })
})

describe('the contact form', () => {
    test('sends the message, then keeps only the name and the address', async () => {
        await open('/en')
        await fillForm()
        const [response] = await Promise.all([contactResponse(), submit()])
        expect(response.status()).toBe(200)

        expect(gmail.mails).toHaveLength(1)
        const { envelope, content } = gmail.mails[0]!
        expect(envelope.to).toEqual(['owner@example.com'])
        expect(content.from).toMatchObject({ name: 'Portfolio - Ada Lovelace', address: 'ada@example.com' })
        expect(content.subject).toBe('A project')
        expect(content.text).toContain('Can we talk about it?')
        expect(content.text).toContain('Ada Lovelace - ada@example.com')

        await expect.poll(values).toEqual({ fullname: 'Ada Lovelace', email: 'ada@example.com', subject: '', message: '' })
        expect(await draft()).toBeNull()
        expect(tab.problems).toEqual([])
    })

    test('shows what is missing, and sends nothing', async () => {
        const sent: string[] = []
        page.on('request', request => request.method() === 'POST' && sent.push(request.url()))
        await open('/en')
        await submit()
        for (const name of ['fullname', 'email', 'subject', 'message']) {
            await expectPage(field(name)).toHaveAttribute('aria-invalid', 'true')
            const error = await field(name).getAttribute('aria-describedby')
            await expectPage(page.locator(`[id="${error}"]`)).toHaveText(/\w/)
        }

        await fillForm()
        await field('email').fill('ada')
        await submit()
        await expectPage(field('email')).toHaveAttribute('aria-invalid', 'true')
        await expectPage(field('fullname')).toHaveAttribute('aria-invalid', 'false')
        expect(sent).toEqual([])
        // The validation library must not need `eval`, which the Content Security Policy refuses
        expect(tab.problems).toEqual([])
    })

    test('after a failure, tells the visitor and offers the draft again on the next load', async () => {
        await open('/en')
        await failToSend()
        await expectPage(notification()).toBeVisible()
        const failure = await notification().innerText()
        // Nothing is lost on the page itself
        expect(await values()).toEqual({ fullname: 'Ada Lovelace', email: 'ada@example.com', subject: 'A project', message: 'Can we talk about it?' })

        await page.reload()
        await restoreButton().waitFor()
        expect(await values()).toEqual({ fullname: 'Ada Lovelace', email: 'ada@example.com', subject: '', message: '' })
        await restoreButton().click()
        await expect.poll(values).toEqual({ fullname: 'Ada Lovelace', email: 'ada@example.com', subject: 'A project', message: 'Can we talk about it?' })

        const [response] = await Promise.all([contactResponse(), submit()])
        expect(response.status()).toBe(200)
        await expect.poll(draft).toBeNull()
        await expectPage(notification()).toBeVisible()
        expect(await notification().innerText()).not.toBe(failure)

        await open('/en')
        expect(await restoreButton().count()).toBe(0)
        expect(await values()).toEqual({ fullname: '', email: '', subject: '', message: '' })
    })

    test('after a failure, the same page can send the message again', async () => {
        await open('/en')
        await failToSend()
        const [response] = await Promise.all([contactResponse(), submit()])
        expect(response.status()).toBe(200)
        expect(gmail.mails).toHaveLength(1)
        expect(gmail.mails[0]!.content.text).toContain('Can we talk about it?')
    })

    test('a new failure replaces the draft, and the offer of the old one', async () => {
        await open('/en')
        await failToSend()
        await page.reload()
        await restoreButton().waitFor()

        gmail.refuseMessages(true)
        await field('subject').fill('Another project')
        await field('message').fill('A newer message')
        await Promise.all([contactResponse(), submit()])
        await expectPage(restoreButton()).toHaveCount(0)

        await page.reload()
        await restoreButton().click()
        await expect.poll(values).toMatchObject({ subject: 'Another project', message: 'A newer message' })
    })

    test('works in a browser that blocks the storage', async () => {
        await page.addInitScript(() => {
            for (const name of ['sessionStorage', 'localStorage']) {
                Object.defineProperty(window, name, { get: () => { throw new DOMException('Blocked', 'SecurityError') } })
            }
        })
        await open('/en')
        await fillForm()
        const [response] = await Promise.all([contactResponse(), submit()])
        expect(response.status()).toBe(200)
        await expect.poll(values).toMatchObject({ subject: '', message: '' })
    })

    test('forgets the draft when the visitor closes the offer', async () => {
        await open('/en')
        await failToSend()
        await page.reload()
        await restoreButton().waitFor()
        await closeButton().click()
        await expect.poll(draft).toBeNull()
        await expectPage(restoreButton()).toHaveCount(0)

        await open('/en')
        expect(await restoreButton().count()).toBe(0)
    })

    test('the draft stays in its tab, and the ones kept by older versions are deleted', async () => {
        await open('/en')
        await failToSend()
        expect(await page.evaluate(() => localStorage.length === 0 || !JSON.stringify(localStorage).includes('ada@example.com'))).toBe(true)

        const other = await tab.context.newPage()
        await other.goto(server.url + '/favicon.svg')
        await other.evaluate(key => localStorage.setItem(key, '{"email":"old@example.com"}'), DRAFT_KEY)
        await other.goto(`${server.url}/en`)
        await expect.poll(() => other.evaluate(key => localStorage.getItem(key), DRAFT_KEY)).toBeNull()
        expect(await other.locator('form [name="email"]').inputValue()).toBe('')
    })
})

describe('changing the language', () => {
    const expectSpanish = async () => {
        await expectPage(page).toHaveURL(`${server.url}/es`)
        await expectPage(page.locator('html')).toHaveAttribute('lang', 'es-ES')
        await expect.poll(async () => languageOf(await page.locator('main').innerText())).toBe('es')
        // The language is remembered for the next visit
        expect(await tab.context.cookies()).toContainEqual(expect.objectContaining({ name: 'i18n_redirected', value: 'es' }))
        expect(tab.problems).toEqual([])
        expect(tab.failedRequests).toEqual([])
    }

    test('from the header of a large screen', async () => {
        await open('/en')
        await page.locator('header').getByRole('button', { name: 'English' }).click()
        await page.getByRole('option', { name: 'Español' }).click()
        await expectSpanish()

        // The sections are new ones: the header must follow them again. The page still grows while its new content
        // settles, which moves the sections: scroll again until the header follows
        for (const section of ['projects', 'contact']) {
            await expectPage(async () => {
                await page.locator(`#${section}`).evaluate(element => element.scrollIntoView({ behavior: 'instant' }))
                await expectPage(page.locator(`header nav a[href="#${section}"]`)).toHaveAttribute('aria-current', /./, { timeout: 1_000 })
            }).toPass({ timeout: 10_000 })
        }
    })

    test('from the menu of a phone', async () => {
        await page.setViewportSize({ width: 390, height: 844 })
        await open('/en')
        await page.locator('header button[aria-expanded="false"]').last().click()
        const menu = page.getByRole('dialog')
        await menu.getByRole('button', { expanded: false }).last().click()
        await menu.getByText('Español').click()
        await expectSpanish()
    })
})

test('each project opens with its pictures, and gives the focus back when it closes', async () => {
    await open('/en')
    const projects = page.locator('#projects button[aria-haspopup="dialog"]')
    const count = await projects.count()
    expect(count).toBeGreaterThan(0)

    for (let index = 0; index < count; index++) {
        await projects.nth(index).click()
        const dialog = page.getByRole('dialog')
        await expectPage(dialog).toContainText((await projects.nth(index).textContent())!)
        // The pictures of the details have their own sizes
        await expect.poll(() => dialog.locator('img').evaluateAll(images =>
            images.length > 0 && (images as HTMLImageElement[]).every(image => image.complete && image.naturalWidth > 0)), { timeout: 10_000 }).toBe(true)
        // The first button of the details closes them, like the Escape key
        await (index % 2 ? page.keyboard.press('Escape') : dialog.getByRole('button').first().click())
        await expectPage(dialog).toHaveCount(0)
        await expectPage(projects.nth(index)).toBeFocused()
    }
    expect(tab.problems).toEqual([])
    expect(tab.failedRequests).toEqual([])
})

test('the carousel stops under a click, and starts again when the mouse leaves', async () => {
    await open('/en')
    const carousel = page.getByRole('region').filter({ has: page.locator('[aria-roledescription="slide"]') })
    const position = () => carousel.locator('[data-slot="container"]').evaluate(element => element.style.transform)
    const isMoving = async () => {
        const before = await position()
        await page.waitForTimeout(300)
        return await position() !== before
    }
    await carousel.scrollIntoViewIfNeeded()
    await expect.poll(isMoving, { timeout: 10_000 }).toBe(true)

    await carousel.hover()
    await page.mouse.down()
    await page.mouse.up()
    await expect.poll(isMoving, { timeout: 10_000 }).toBe(false)
    await page.mouse.move(0, 0)
    await expect.poll(isMoving, { timeout: 10_000 }).toBe(true)
})

test('the email button copies the address, plays its animation, then comes back', async () => {
    await tab.context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.clock.install()
    await open('/en')
    const address = (await page.locator('#about a[href^="mailto:"]').getAttribute('href'))!.replace('mailto:', '')
    const button = page.locator('#about button').filter({ has: page.locator('svg rect') })
    const label = await button.innerText()

    // The player is served by the site: from a CDN, it would be blocked by the tests
    const player = page.waitForResponse(response => response.url().endsWith('.wasm') && response.ok())
    await button.click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address)
    expect(await button.innerText()).not.toBe(label)
    await player
    await expectPage(page.locator('#about canvas')).toHaveCount(1)

    await page.clock.runFor(9_000)
    expect(await button.innerText()).not.toBe(label)
    await page.clock.runFor(2_000)
    await expectPage(button).toHaveText(label)
    await expectPage(page.locator('#about canvas')).toHaveCount(0)
    expect(tab.problems).toEqual([])
})

test('copying the address again restarts the delay before the button comes back', async () => {
    await tab.context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.clock.install()
    await open('/en')
    const button = page.locator('#about button').filter({ has: page.locator('svg rect') })
    const label = await button.innerText()

    await button.click()
    await expectPage(button).not.toHaveText(label)
    await page.clock.runFor(6_000)
    await button.click()
    // 12 seconds after the first copy, but 6 after the second
    await page.clock.runFor(6_000)
    expect(await button.innerText()).not.toBe(label)
    await page.clock.runFor(5_000)
    await expectPage(button).toHaveText(label)
})

test('an icon that the site fails to serve is not requested from another site', async () => {
    await open('/en')
    // The icons of the details are only requested when they open
    const refused = page.waitForResponse(response => response.url().includes('/api/_nuxt_icon/') && response.status() === 502)
    await page.route('**/api/_nuxt_icon/**', route => route.fulfill({ status: 502 }))
    await page.locator('#projects button[aria-haspopup="dialog"]').first().click()
    await refused
    // Leaves time for a second request: any request to another site is blocked, and fails the test
    await page.waitForTimeout(1_000)
})

test('the error page leads back to the site', async () => {
    await page.goto('/en/nothing-here')
    await page.locator('main').getByRole('button').or(page.locator('main').getByRole('link')).first().click()
    await expectPage(page.locator('#contact form')).toBeVisible()
    expect(new URL(page.url()).pathname).toMatch(/^\/(en)?$/)
})
