import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { gatewayService } from './gateway/service.js'
import { identityService } from './identity/service.js'
import { taskService } from './tasks/service.js'
import { listen, localFetch, makeTransport } from './shared/http.js'
import { memoryRepositories } from './shared/repositories.js'

export function createDemo() {
  const { users, tasks } = memoryRepositories()
  const internalKey = randomBytes(32).toString('hex')
  const handlers = {
    identity: identityService(users, internalKey),
    tasks: taskService(tasks, internalKey),
  }
  const call = makeTransport(localFetch(handlers), {
    identity: 'http://identity', tasks: 'http://tasks',
  }, internalKey)
  return gatewayService(call, randomBytes(32).toString('hex'))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  listen(createDemo(), Number(process.env.PORT ?? '8080'), '127.0.0.1')
}
