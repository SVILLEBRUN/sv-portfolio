export const LOCALES = [
    { code: 'fr', path: '/', lang: 'fr-FR' },
    { code: 'en', path: '/en', lang: 'en-US' },
    { code: 'es', path: '/es', lang: 'es-ES' }
] as const

export const decodeEntities = (text: string) => text
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

export function attributes(tag: string): Record<string, string> {
    return Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name!, decodeEntities(value!)]))
}

export const tags = (html: string, name: string) =>
    [...html.matchAll(new RegExp(`<${name}\\s[^>]*>`, 'g'))].map(([tag]) => attributes(tag))

// The elements of the page, without its scripts and styles
export const markup = (html: string) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '')

export const text = (html: string) => decodeEntities(markup(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ')

export const element = (html: string, name: string) =>
    text(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(html)?.[1] ?? '').trim()

// Everyday words that the two other languages don't have
const COMMON_WORDS = {
    fr: ['des', 'et', 'les', 'avec', 'pour', 'une'],
    en: ['the', 'and', 'with', 'for', 'to', 'of'],
    es: ['los', 'y', 'con', 'para', 'una', 'el']
}

export function languageOf(content: string) {
    const words = content.toLowerCase().split(/[^\p{L}]+/u)
    const scores = Object.entries(COMMON_WORDS).map(([code, common]) => ({ code, score: words.filter(word => common.includes(word)).length }))
    return scores.sort((a, b) => b.score - a.score)[0]!.code
}
