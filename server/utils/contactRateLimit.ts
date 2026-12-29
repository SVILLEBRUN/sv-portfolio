// Kept in memory: production runs a single container, and a restart only resets the counters
const WINDOW_MS = 60 * 60 * 1000
const MAX_PER_VISITOR = 5
// Protects the mailbox and the Gmail quota when the messages come from many addresses
const MAX_TOTAL = 30

const sentByVisitor = new Map<string, number>()
let sentTotal = 0
let windowStart = 0

export function consumeContactQuota(visitor: string): boolean {
    const now = Date.now()
    if (now - windowStart >= WINDOW_MS) {
        sentByVisitor.clear()
        sentTotal = 0
        windowStart = now
    }

    const sent = sentByVisitor.get(visitor) ?? 0
    if (sent >= MAX_PER_VISITOR || sentTotal >= MAX_TOTAL) return false

    sentByVisitor.set(visitor, sent + 1)
    sentTotal++
    return true
}
