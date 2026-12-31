import { afterAll, afterEach } from 'vitest'
import { recordBlocked, takeBlocked } from './blocked.ts'
import { guardNetwork } from './network-guard.ts'

guardNetwork({ onBlocked: recordBlocked })

// Stop with the test run, even when it is killed: the servers and the browser started here then stop too
process.on('disconnect', () => process.exit(1))

const check = async () => {
    const targets = await takeBlocked()
    if (targets.length) throw new Error(`Outgoing connections during the test: ${targets.join(', ')}`)
}
afterEach(check)
// What a server did after the last test, while it was stopping
afterAll(check)
