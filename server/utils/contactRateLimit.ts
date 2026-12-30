import { isIPv6 } from 'node:net'

// Kept in memory: production runs a single container, and a restart only resets the counters
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const MAX_PER_VISITOR = 5
// Protect the mailbox and the Gmail quota when the messages come from many addresses
const MAX_PER_HOUR = 30
const MAX_PER_DAY = 100

const sentByVisitor = new Map<string, number>()
let sentThisHour = 0
let hourStart = 0
let sentToday = 0
let dayStart = 0

// An IPv6 subscriber gets a whole /64 network, so count the network and not the address
function getVisitorKey(ip: string): string {
    if (!isIPv6(ip)) return ip

    const mappedIPv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1]
    if (mappedIPv4) return mappedIPv4

    const [head = '', tail] = ip.split('::')
    const groups = head.split(':').filter(Boolean)
    if (tail !== undefined) {
        const tailGroups = tail.split(':').filter(Boolean)
        while (groups.length + tailGroups.length < 8) groups.push('0')
        groups.push(...tailGroups)
    }
    return groups.slice(0, 4).map(group => parseInt(group, 16).toString(16)).join(':') + '::/64'
}

export function consumeContactQuota(ip: string): boolean {
    const now = Date.now()
    if (now - hourStart >= HOUR_MS) {
        sentByVisitor.clear()
        sentThisHour = 0
        hourStart = now
    }
    if (now - dayStart >= DAY_MS) {
        sentToday = 0
        dayStart = now
    }

    const visitor = getVisitorKey(ip)
    const sent = sentByVisitor.get(visitor) ?? 0
    if (sent >= MAX_PER_VISITOR || sentThisHour >= MAX_PER_HOUR || sentToday >= MAX_PER_DAY) return false

    sentByVisitor.set(visitor, sent + 1)
    sentThisHour++
    sentToday++
    return true
}

// A failed message must not use up the quota shared by everyone. The visitor's own
// count is kept, so that failures can't be repeated without limit
export function refundSharedContactQuota(): void {
    sentThisHour = Math.max(0, sentThisHour - 1)
    sentToday = Math.max(0, sentToday - 1)
}
