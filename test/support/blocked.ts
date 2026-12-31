// Connections refused by the network guard since the last check, in this process and in the servers it started
let blocked: string[] = []

// For each running server, waits until it has reported the connections refused so far
export const runningServers = new Set<() => Promise<void>>()

export const recordBlocked = (target: string) => {
    blocked.push(target)
}

export async function takeBlocked() {
    await Promise.all([...runningServers].map(synchronize => synchronize()))
    const targets = blocked
    blocked = []
    return targets
}
