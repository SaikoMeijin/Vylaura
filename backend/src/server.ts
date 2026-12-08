import { createApp } from './app.js'
import { env } from './config/env.js'
import { logger } from './lib/logger.js'
import { registerJobs, stopJobs } from './jobs/index.js'
import { closeDb } from './db/client.js'

const app = createApp()

const server = app.listen(env.PORT, () => {
  logger.info(`salon-backend listening on http://localhost:${env.PORT}/api/v1`)
})

// The API stays up even if the queue cannot start - a receptionist must still
// be able to ring up a bill. The consequence is deferred work, not downtime.
registerJobs().catch((err) => {
  logger.error({ err }, 'background jobs failed to start; API continues without them')
})

// Railway sends SIGTERM on redeploy. Finish in-flight requests first -
// dropping one mid-invoice would leave a receptionist staring at a spinner
// with a customer in front of them.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    logger.info(`${signal} received, shutting down`)
    server.close(async () => {
      // Let an in-flight job finish rather than killing it mid-WhatsApp-send.
      await stopJobs().catch(() => {})
      await closeDb().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  })
}
