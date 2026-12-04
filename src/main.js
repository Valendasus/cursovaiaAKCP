import { identityService } from './identity/service.js'
import { taskService } from './tasks/service.js'
import { gatewayService } from './gateway/service.js'
import { mongoRepository } from './shared/repositories.js'
import { listen, makeTransport } from './shared/http.js'

function setting(name, minimum = 1) {
  const value = process.env[name]
  if (!value || value.length < minimum) throw new Error('Укажите ' + name + ' (' + minimum + '+ символов)')
  return value
}

const mode = process.argv[2] ?? 'gateway'
const internalKey = setting('INTERNAL_KEY', 32)
const ports = { gateway: 8080, identity: 8081, tasks: 8082 }
if (!Object.hasOwn(ports, mode)) throw new Error('Неизвестный сервис: ' + mode)

let handler
let repository
if (mode === 'gateway') {
  const call = makeTransport(fetch, {
    identity: setting('IDENTITY_URL'), tasks: setting('TASKS_URL'),
  }, internalKey)
  handler = gatewayService(call, setting('SESSION_SECRET', 32))
} else {
  repository = await mongoRepository(mode, setting('MONGO_URI'))
  handler = mode === 'identity' ? identityService(repository, internalKey) : taskService(repository, internalKey)
}

const server = listen(handler, Number(process.env.PORT ?? ports[mode]), process.env.HOST ?? '127.0.0.1')
function stop() {
  server.close(async () => {
    await repository?.close()
  })
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
