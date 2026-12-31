import { chromium, type Browser, type BrowserContextOptions } from 'playwright'
import { recordBlocked } from './blocked.ts'

export const startBrowser = () => chromium.launch()

// Opens a tab in its own session. The site may only talk to its own server, and its console must stay clean:
// hydration errors and violations of the Content Security Policy are only visible there.
export async function openTab(browser: Browser, url: string, options: BrowserContextOptions = {}) {
    const context = await browser.newContext({ baseURL: url, locale: 'en-US', reducedMotion: 'reduce', ...options })
    await context.route(target => target.origin !== url, (route) => {
        recordBlocked(route.request().url())
        return route.abort()
    })

    // Shorter than the time limit of the tests, so that a failure tells which element was missing
    context.setDefaultTimeout(10_000)

    const problems: string[] = []
    const failedRequests: string[] = []
    const page = await context.newPage()
    page.on('pageerror', error => problems.push(error.message))
    page.on('console', (message) => {
        const isReport = /Content Security Policy|hydrat/i.test(message.text())
        // The answers in error are listed apart: some tests cause them on purpose
        if (isReport || (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))) problems.push(message.text())
    })
    page.on('response', (response) => {
        if (response.status() >= 400) failedRequests.push(`${response.status()} ${new URL(response.url()).pathname}`)
    })

    return { page, context, problems, failedRequests }
}
