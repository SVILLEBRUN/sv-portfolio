// ipx accepts any transformation by default, some of them costly: only allow the modifiers our pages generate.
// Using a new NuxtImg prop (another format, fit...) means adding its modifier here.
const MODIFIER = '(?:f_webp|fit_inside|q_\\d{1,3}|[wh]_\\d{1,4}|s_\\d{1,4}x\\d{1,4})'
const ALLOWED_PATH = new RegExp(`^/_ipx/${MODIFIER}(?:&${MODIFIER})*/`)

export default defineEventHandler((event) => {
    if (!event.path.startsWith('/_ipx/')) return

    // ipx resolves '..' segments before reading the modifiers: check the same resolved path
    const { pathname } = new URL(`http://localhost${event.path}`)
    if (ALLOWED_PATH.test(pathname)) return

    setResponseStatus(event, 400)
    return 'Image transformation not allowed, see server/middleware/restrictImages.ts'
})
