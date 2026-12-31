
export default defineNuxtConfig({
    compatibilityDate: '2025-07-15',
    devtools: { enabled: false },
    css: ['~/assets/css/main.css'],
    modules: ['@nuxt/ui', '@nuxt/content', '@nuxtjs/i18n', '@vueuse/motion/nuxt', '@nuxt/image', '@nuxtjs/seo'],
    app: {
        head: {
            link: [
                { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg?v=1' }
            ]
        }
    },
    image: {
        dir: 'assets/images',
        ipx: {
            maxAge: 2592000,
            // Largest size requested by the pages is 1440px, see server/middleware/restrictImages.ts
            maxOutputDimension: 2048
        }
    },
    icon: {
        // Every icon comes from the installed @iconify-json collections. By default, the server and the browser would
        // request any other one from api.iconify.design
        fallbackToApi: false
    },
    fonts: {
        families: [
            { name: 'Plus Jakarta Sans', provider: 'google', weights: ['200 800'], styles: ['normal', 'italic'] }
        ]
    },
    components: [
        {
            path: '~/components',
            pathPrefix: false
        }
    ],
    site: {
        url: 'https://sebastien-villebrun.com',
        name: 'Sébastien VILLEBRUN - Développeur Full Stack Node.js & Vue.js & Ruby on Rails',
        description: 'Développeur Full Stack spécialisé dans la conception d\'applications SaaS web et mobile performantes, scalables et centrées sur l\'expérience utilisateur.',
        defaultLocale: 'fr',
    },
    seo: {
        redirectToCanonicalSiteUrl: true,
    },
    // Bundled with @nuxtjs/seo but not used here. They would respectively expose an image generator that needs a
    // secret (our og:image is a static file), publish /llms.txt and Markdown copies of the pages, and make every
    // open page poll the server
    ogImage: false,
    aiReady: false,
    skewProtection: false,
    i18n: {
        baseUrl: 'https://sebastien-villebrun.com',
        locales: [
            { code: 'fr', name: 'Français', language: 'fr-FR', dir: 'ltr' },
            { code: 'en', name: 'English', language: 'en-US', dir: 'ltr' },
            { code: 'es', name: 'Español', language: 'es-ES', dir: 'ltr' }
        ],
        // The default locale only lives at the root: '/fr' would duplicate '/'
        strategy: 'prefix_except_default',
        defaultLocale: 'fr',
        detectBrowserLanguage: { useCookie: true, fallbackLocale: 'fr', cookieKey: 'i18n_redirected', redirectOn: 'root' }
    },
    routeRules: {
        '/**': {
            headers: {
                'X-Content-Type-Options': 'nosniff',
                'X-Frame-Options': 'SAMEORIGIN',
                'Referrer-Policy': 'strict-origin-when-cross-origin',
                // No Strict-Transport-Security: nginx sends it, once for the whole domain (Deply_on_RaspberryPi)
                'Content-Security-Policy': "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
                // Only reported in the browser console for now: enforce it once production shows no violation
                'Content-Security-Policy-Report-Only': [
                    "default-src 'self'",
                    // Nuxt and Cloudflare write inline scripts, Nuxt Content and dotLottie run WebAssembly
                    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
                    "style-src 'self' 'unsafe-inline'",
                    "img-src 'self' data:",
                    "worker-src 'self' blob:"
                ].join('; ')
            }
        },
        // '/fr' used to be served and was crawled, send it permanently to the root
        '/fr': { redirect: { to: '/', statusCode: 301 } },
        '/fr/**': { redirect: { to: '/', statusCode: 301 } }
    },
    vite: {
        // Development only: the warmup of Nuxt 4.7 runs the dotLottie WASM file that EmailButton.vue imports as a
        // mere URL, and fails on its "wbg" import. The first page load is a bit slower without it.
        warmupEntry: false
    },
    nitro: {
        storage: {
            // The default in-memory cache never evicts, and visitors choose some of its keys (icons, sitemap)
            cache: { driver: 'lru-cache', max: 500, maxSize: 20_000_000 }
        }
    },
    runtimeConfig: {
        mailUser: process.env.NUXT_MAIL_USER,
        mailPass: process.env.NUXT_MAIL_PASS,
        mailTarget: process.env.NUXT_MAIL_TARGET
    }
})
