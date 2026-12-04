import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { queries } from '../src/gateway/web/api.js'

const marker = randomBytes(5).toString('hex')
const project = 'dom-verify-' + marker
const env = {
  ...process.env,
  WEB_PORT: '0',
  INTERNAL_KEY: randomBytes(32).toString('hex'),
  SESSION_SECRET: randomBytes(32).toString('hex'),
}

function compose(args, capture = false) {
  return execFileSync('docker', ['compose', '-p', project, ...args], {
    env, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  })
}

function address() {
  const published = compose(['port', 'gateway', '8080'], true).trim()
  assert.match(published, /^127\.0\.0\.1:[1-9]\d*$/)
  return new URL('http://' + published)
}

async function request(url, operation, variables, token) {
  const response = await fetch(new URL('/graphql', url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify({ query: queries[operation], variables }),
    signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 200)
  return response.json()
}

async function run(url, operation, variables, token) {
  const result = await request(url, operation, variables, token)
  assert.equal(result.errors, undefined, JSON.stringify(result.errors))
  return result.data[operation]
}

async function checkHealth(url) {
  const response = await fetch(new URL('/health', url), { signal: AbortSignal.timeout(8000) })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
}

async function checkFamily(url) {
  const ownerInput = { email: 'owner-' + marker + '@example.test', password: randomBytes(16).toString('hex') }
  const owner = await run(url, 'register', {
    input: { ...ownerInput, name: 'Анна', homeName: 'Проверка Compose' },
  })
  const ownerBoard = await run(url, 'dashboard', {}, owner.token)
  const member = await run(url, 'register', {
    input: {
      email: 'member-' + marker + '@example.test', password: randomBytes(16).toString('hex'),
      name: 'Илья', invite: ownerBoard.family.invite,
    },
  })
  const task = await run(url, 'createTask', {
    input: { title: 'Проверить состояние стенда', dueDate: '2099-01-01' },
  }, owner.token)
  const assigned = await run(url, 'assignTask',
    { id: task.id, version: task.version, assigneeId: member.user.id }, owner.token)
  const results = await Promise.all(Array.from({ length: 8 }, () => request(url, 'advanceTask',
    { id: assigned.id, version: assigned.version, status: 'DONE' }, member.token)))
  assert.equal(results.filter(result => result.data?.advanceTask?.status === 'DONE').length, 1)
  assert.equal(results.filter(result => result.errors?.[0]?.extensions?.code === 'CONFLICT').length, 7)
  console.log('HTTP /health, регистрация, назначение и восемь конкурирующих запросов проверены.')
  return { ownerInput, taskId: task.id, version: assigned.version + 1 }
}

let failure
try {
  compose(['up', '--build', '-d', '--wait', '--wait-timeout', '120'])
  const url = address()
  await checkHealth(url)
  const saved = await checkFamily(url)
  compose(['stop'])
  compose(['up', '-d', '--wait', '--wait-timeout', '90'])
  const restarted = address()
  await checkHealth(restarted)
  const session = await run(restarted, 'login', { input: saved.ownerInput })
  const dashboard = await run(restarted, 'dashboard', {}, session.token)
  const task = dashboard.tasks.find(({ id }) => id === saved.taskId)
  assert.equal(dashboard.family.members.length, 2)
  assert.equal(task?.status, 'DONE')
  assert.equal(task.version, saved.version)
  assert.ok(task.completedAt)
  console.log('После повторного запуска Compose MongoDB сохранила участников, статус и версию задачи.')
} catch (error) {
  failure = error
  console.error(error.message)
} finally {
  try {
    compose(['down', '--volumes', '--remove-orphans'])
  } catch (error) {
    failure ??= error
    console.error('Не удалось удалить временный стенд ' + project + '.')
  }
}
if (failure) process.exitCode = 1
