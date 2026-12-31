// Refuses every connection that leaves this machine and reports it, so that a test fails even when the code under
// test swallows the error. Used in the test process and in the servers it starts.
import dns from 'node:dns'
import { syncBuiltinESMExports } from 'node:module'
import net from 'node:net'

export type GuardOptions = {
    onBlocked: (target: string) => void
    // Host names sent to a server of this machine instead, e.g. Gmail to the fake SMTP server
    redirect?: { host: string, port: number }
    // Host names that stay reachable
    allow?: string[]
}

// Address given to the redirected host name: reserved for documentation, so it belongs to nobody
const REDIRECTED_ADDRESS = '192.0.2.25'

const isLocal = (host: string) => host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)

class BlockedError extends Error {
    code = 'EBLOCKED'
}

export function guardNetwork({ onBlocked, redirect, allow = [] }: GuardOptions) {
    const block = (target: string) => {
        onBlocked(target)
        return new BlockedError(`Outgoing connection blocked by the tests: ${target}`)
    }

    // Connections: http, https, fetch and TLS all go through this method
    const connect = net.Socket.prototype.connect
    net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
        // net.connect() passes its already normalized arguments as a single array
        const [first, second] = Array.isArray(args[0]) ? args[0] : args
        const options = typeof first === 'object' && first !== null
            ? first
            : Number.isNaN(Number(first)) ? { path: first } : { port: first, host: typeof second === 'string' ? second : undefined }
        if (options.path) return connect.apply(this, args as any)

        const host: string = options.host || 'localhost'
        if (redirect && (host === redirect.host || host === REDIRECTED_ADDRESS)) {
            const listener = args.flat().findLast(arg => typeof arg === 'function')
            return connect.call(this, { port: redirect.port, host: '127.0.0.1' }, listener)
        }
        if (isLocal(host) || allow.includes(host)) return connect.apply(this, args as any)

        const error = block(`${host}:${options.port}`)
        process.nextTick(() => this.destroy(error))
        return this
    } as typeof connect

    // Name lookups: they leave the machine too, and some code resolves a name before connecting to its address
    const isAllowedName = (name: unknown) => typeof name !== 'string' || isLocal(name) || net.isIP(name) > 0 || allow.includes(name)
    const targets: any[] = [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]
    for (const target of targets) {
        const isPromise = target === dns.promises || target === dns.promises.Resolver.prototype
        for (const method of ['lookup', ...Object.getOwnPropertyNames(target).filter(name => name.startsWith('resolve'))]) {
            const original = target[method]
            if (typeof original !== 'function') continue
            target[method] = function (name: unknown, ...args: any[]) {
                if (redirect && name === redirect.host) name = REDIRECTED_ADDRESS
                if (method !== 'lookup' && name === REDIRECTED_ADDRESS) {
                    return isPromise ? Promise.resolve([name]) : process.nextTick(args.at(-1), null, [name])
                }
                if (isAllowedName(name)) return original.call(this, name, ...args)

                const error = block(`DNS ${name}`)
                if (isPromise) return Promise.reject(error)
                process.nextTick(args.at(-1), error)
            }
        }
    }
    syncBuiltinESMExports()
}
