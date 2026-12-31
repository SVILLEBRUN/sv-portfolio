// Removes the containers given as arguments as soon as the tests end, even when they are killed: `docker run` leaves
// its container running in that case.
import { spawnSync } from 'node:child_process'

process.on('disconnect', () => {
    spawnSync('docker', ['rm', '--force', '--volumes', ...process.argv.slice(2)], { stdio: 'ignore' })
    process.exit()
})
