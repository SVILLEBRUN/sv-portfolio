// Loaded before the production server (`node --import`): keeps it on this machine and gives it a clock that only
// moves when a test says so. The server itself is the one `pnpm build` produces.
import net from 'node:net'
import { guardNetwork } from './network-guard.ts'

const smtpPort = Number(process.env.TEST_SMTP_PORT)

guardNetwork({
    onBlocked: target => process.send!({ type: 'blocked', target }),
    redirect: smtpPort ? { host: 'smtp.gmail.com', port: smtpPort } : undefined
})

// Any free port, chosen by the system: a fixed one could belong to a development server
const listen = net.Server.prototype.listen
net.Server.prototype.listen = function (this: net.Server, ...args: any[]) {
    this.once('listening', () => process.send!({ type: 'listening', port: (this.address() as net.AddressInfo).port }))
    return listen.call(this, { port: 0, host: '127.0.0.1' }, args.findLast(arg => typeof arg === 'function'))
} as typeof listen

let now = Number(process.env.TEST_NOW)
const RealDate = Date
globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [now], newTarget),
    apply: () => new RealDate(now).toString(),
    get: (target, property) => property === 'now' ? () => now : Reflect.get(target, property)
})

// The answer also proves that every message sent before it has arrived
process.on('message', (message: { now: number }) => {
    now = message.now
    process.send!({ type: 'synchronized' })
})
// Stop with the test run, even when it is killed
process.on('disconnect', () => process.exit(1))
