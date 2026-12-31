import nodemailer from 'nodemailer'
import { createHash } from 'crypto'
import { z } from 'zod'

const MAX_BODY_BYTES = 100_000

// Nodemailer also accepts objects in these fields (file path, URL, raw message,
// headers...), so anything other than a plain string must never reach it
const singleLine = (max: number) => z.string().min(1).max(max).regex(/^\P{Cc}*$/u)

const contactSchema = z.object({
    from: singleLine(500),
    replyTo: z.email().max(254),
    subject: singleLine(300),
    text: z.string().min(1).max(25_000),
})

export default defineEventHandler(async (event) => {
    const config = useRuntimeConfig()

    if (!config.mailUser || !config.mailPass || !config.mailTarget) {
        throw createError({
            statusCode: 500,
            statusMessage: 'Unable to send message.',
        })
    }

    // Checked before the body is loaded in memory. A chunked body has no declared length: refuse it too
    const contentLength = Number(getRequestHeader(event, 'content-length') ?? NaN)
    if (!(contentLength <= MAX_BODY_BYTES)) {
        throw createError({
            statusCode: 413,
            statusMessage: 'Message too large.',
        })
    }

    const result = contactSchema.safeParse(await readBody(event))
    if (!result.success) {
        throw createError({
            statusCode: 400,
            statusMessage: 'Invalid fields.',
        })
    }
    const { from, replyTo, subject, text } = result.data

    // Cloudflare overwrites this header, unlike X-Forwarded-For which the client can prefill
    const visitor = getRequestHeader(event, 'cf-connecting-ip') ?? getRequestIP(event) ?? 'unknown'
    if (!consumeContactQuota(visitor)) {
        throw createError({
            statusCode: 429,
            statusMessage: 'Too many messages.',
        })
    }

    const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: config.mailUser,
            pass: config.mailPass,
        },
        disableFileAccess: true,
        disableUrlAccess: true,
    })

    try {
        await transporter.sendMail({
            // An object, not a string: a name holding an '@', a quote or a parenthesis would make the address unreadable
            from: { name: from, address: replyTo },
            replyTo,
            to: config.mailTarget,
            subject,
            text,
        })
    } catch (error) {
        refundSharedContactQuota()
        // The full error can contain visitor data and line breaks: only log its code
        console.error('[API/Contact] Failed to send email via Nodemailer:', (error as { code?: string }).code ?? 'unknown')
        throw createError({
            statusCode: 500,
            statusMessage: 'Unable to send message.',
        })
    }

    const emailHash = createHash('sha256').update(replyTo).digest('hex').substring(0, 10)
    console.info(`[API/Contact] Email from ${emailHash} sent successfully !`)

    return { success: true }
})
