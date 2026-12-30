// Only the contact form needs a large body, and its endpoint applies its own limit.
// Everywhere else the body stays tiny: the only other route reading one is the Nuxt Content query
// endpoint, and our own queries (sent by browsers without WebAssembly) are about 100 bytes long.
const MAX_BODY_BYTES = 1_000

export default defineEventHandler((event) => {
    if (event.path.split('?')[0] === '/api/contact') return

    // A chunked body has no declared length: refuse it too. Requests made by the server
    // to itself while rendering have neither header, so they always pass
    const isChunked = getRequestHeader(event, 'transfer-encoding') !== undefined
    const contentLength = Number(getRequestHeader(event, 'content-length') ?? 0)
    if (!isChunked && contentLength <= MAX_BODY_BYTES) return

    // Plain response instead of an error: rendering the error page would cost more than the refusal
    setResponseStatus(event, 413)
    return 'Payload too large'
})
