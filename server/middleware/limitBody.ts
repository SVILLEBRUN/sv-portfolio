// Only the contact form needs a large body, and its endpoint applies its own limit.
// Everywhere else the body stays tiny: the only other route reading one is the Nuxt Content query
// endpoint, and our own queries (sent by browsers without WebAssembly) are about 100 bytes long.
const MAX_BODY_BYTES = 1_000

export default defineEventHandler((event) => {
    if (event.path.split('?')[0] === '/api/contact') return

    // A chunked body has no declared length: refuse it too. Look for what is forbidden rather than for
    // missing headers: the requests Nuxt Content makes to this server while rendering can carry
    // "undefined" as a value, and Node already rejects such values when they come from the network
    const isChunked = /chunked/i.test(getRequestHeader(event, 'transfer-encoding') ?? '')
    const isTooLong = Number(getRequestHeader(event, 'content-length')) > MAX_BODY_BYTES
    if (!isChunked && !isTooLong) return

    // Plain response instead of an error: rendering the error page would cost more than the refusal
    setResponseStatus(event, 413)
    return 'Payload too large'
})
