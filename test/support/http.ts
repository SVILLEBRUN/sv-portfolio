import http from 'node:http'

export type Response = { status: number, headers: http.IncomingHttpHeaders, body: Buffer, text: string }

export type RequestOptions = {
    method?: string
    headers?: Record<string, string>
    body?: string | Buffer
    // Sends the body without declaring its length
    chunked?: boolean
}

// fetch() would follow redirects, rewrite '..' in paths and always declare the length of the body
export function request(baseUrl: string, path: string, { method = 'GET', headers = {}, body, chunked }: RequestOptions = {}): Promise<Response> {
    const { hostname, port } = new URL(baseUrl)
    const length = body === undefined || chunked ? {} : { 'content-length': String(Buffer.byteLength(body)) }

    return new Promise((resolve, reject) => {
        const req = http.request({ hostname, port, path, method, headers: { ...length, ...headers } }, (res) => {
            const chunks: Buffer[] = []
            res.on('data', chunk => chunks.push(chunk))
            res.on('error', reject)
            res.on('end', () => {
                const buffer = Buffer.concat(chunks)
                resolve({ status: res.statusCode!, headers: res.headers, body: buffer, text: buffer.toString() })
            })
        })
        req.on('error', reject)
        // Two writes, otherwise Node declares the length by itself
        if (chunked && body !== undefined) {
            req.write(body.slice(0, 1))
            req.end(body.slice(1))
        } else {
            req.end(body)
        }
    })
}
