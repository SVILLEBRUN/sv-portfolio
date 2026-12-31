// Plays the part of smtp.gmail.com: the network guard sends the connections of the server here. The certificate is
// made by global-setup.ts, and only the servers started by the tests trust it.
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import tls from 'node:tls'
import PostalMime, { type Email } from 'postal-mime'
import { paths } from './paths.ts'

export type ReceivedMail = { login: string, envelope: { from: string, to: string[] }, content: Email }

export async function startGmail() {
    const mails: ReceivedMail[] = []
    const state = { refuseMessages: false, connections: 0 }
    const sockets = new Set<tls.TLSSocket>()

    const server = tls.createServer({ key: readFileSync(paths.tlsKey), cert: readFileSync(paths.tlsCert) }, (socket) => {
        state.connections++
        sockets.add(socket)
        socket.on('close', () => sockets.delete(socket))
        socket.on('error', () => {})
        const reply = (line: string) => socket.write(`${line}\r\n`)

        let buffer = ''
        let isData = false
        let login = ''
        let envelope: ReceivedMail['envelope'] = { from: '', to: [] }

        // latin1 keeps every byte as it is
        socket.setEncoding('latin1')
        reply('220 smtp.gmail.com ESMTP test')
        socket.on('data', async (chunk: string) => {
            buffer += chunk
            while (true) {
                const separator = isData ? '\r\n.\r\n' : '\r\n'
                const end = buffer.indexOf(separator)
                if (end === -1) return
                const line = buffer.slice(0, end)
                buffer = buffer.slice(end + separator.length)

                if (isData) {
                    isData = false
                    const raw = Buffer.from(line.replace(/^\.\./gm, '.'), 'latin1')
                    mails.push({ login, envelope, content: await PostalMime.parse(raw) })
                    envelope = { from: '', to: [] }
                    reply('250 OK')
                } else if (/^EHLO /i.test(line)) {
                    reply('250-smtp.gmail.com')
                    reply('250 AUTH PLAIN')
                } else if (/^AUTH PLAIN /i.test(line)) {
                    const [, user, password] = Buffer.from(line.slice(11), 'base64').toString().split('\0')
                    login = `${user}:${password}`
                    reply('235 Accepted')
                } else if (/^MAIL FROM:/i.test(line)) {
                    envelope.from = /<(.*?)>/.exec(line)![1]!
                    reply(state.refuseMessages ? '550 Refused' : '250 OK')
                } else if (/^RCPT TO:/i.test(line)) {
                    envelope.to.push(/<(.*?)>/.exec(line)![1]!)
                    reply('250 OK')
                } else if (/^DATA$/i.test(line)) {
                    isData = true
                    reply('354 Go ahead')
                } else if (/^QUIT$/i.test(line)) {
                    reply('221 Bye')
                    socket.end()
                } else {
                    reply('502 Not implemented')
                }
            }
        })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))

    return {
        port: (server.address() as AddressInfo).port,
        mails,
        connections: () => state.connections,
        // Makes Gmail refuse every message, or accept them again
        refuseMessages(refuse: boolean) {
            state.refuseMessages = refuse
        },
        async stop() {
            for (const socket of sockets) socket.destroy()
            await new Promise(resolve => server.close(resolve))
        }
    }
}
