import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemo } from '../src/demo.js'
import { gatewayService } from '../src/gateway/service.js'
import { makeTransport } from '../src/shared/http.js'
import { identityService } from '../src/identity/service.js'
import { memoryRepositories } from '../src/shared/repositories.js'
import { makeToken, readActor } from '../src/shared/security.js'
import { recommend } from '../src/gateway/recommendation.js'
import { queries } from '../src/gateway/web/api.js'

const password = 'Household-2026'

function fixture() {
  const handler = createDemo()
  async function gql(operation, variables, token, query = queries[operation]) {
    const response = await handler(new Request('http://home.local/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify({ query, variables }),
    }))
    assert.equal(response.status, 200)
    return response.json()
  }
  async function run(operation, variables, token) {
    const result = await gql(operation, variables, token)
    assert.equal(result.errors, undefined, JSON.stringify(result.errors))
    return result.data[operation]
  }
  async function register(name, fields) {
    return run('register', { input: { name, email: name + '@example.test', password, ...fields } })
  }
  async function family(name = 'owner') {
    const owner = await register(name, { homeName: 'Наш дом' })
    const dashboard = await run('dashboard', {}, owner.token)
    const member = await register(name + '2', { invite: dashboard.family.invite })
    return { owner, member }
  }
  const create = (token, assigneeId = null) => run('createTask',
    { input: { title: 'Помыть посуду', dueDate: '2026-12-08', assigneeId } }, token)
  return { gql, run, register, family, create, handler }
}

function hasError(response, code) {
  assert.equal(response.errors?.[0]?.extensions?.code, code, JSON.stringify(response))
}

test('регистрация, вход и приглашение в семью', async () => {
  const { family, gql, run } = fixture()
  const { owner, member } = await family()
  const token = await run('login', { input: { email: 'OWNER2@example.test', password } })
  assert.equal(token.user.id, member.user.id)
  const ownerBoard = await run('dashboard', {}, owner.token)
  const memberBoard = await run('dashboard', {}, token.token)
  assert.equal(ownerBoard.family.members.length, 2)
  assert.equal(memberBoard.family.invite, null)
  assert.equal(memberBoard.recommended, null)
  assert.equal(ownerBoard.family.id, memberBoard.family.id)
  const bad = await gql('login', { input: { email: 'owner2@example.test', password: 'wrongpass' } })
  hasError(bad, 'UNAUTHENTICATED')
})

test('код приглашения и уникальность почты', async () => {
  const { register, gql } = fixture()
  await register('owner', { homeName: 'Наш дом' })
  hasError(await gql('register', {
    input: { name: 'Другой', email: 'OWNER@example.test', password, homeName: 'Семья' },
  }), 'CONFLICT')
  hasError(await gql('register', {
    input: { name: 'Гость', email: 'guest@example.test', password, invite: '0011223344556677' },
  }), 'NOT_FOUND')
})

test('жизненный цикл задачи и история выполнения', async () => {
  const f = fixture()
  const { owner, member } = await f.family()
  const created = await f.create(owner.token)
  assert.equal(created.status, 'OPEN')
  assert.equal(created.assigneeId, null)
  const assigned = await f.run('assignTask', {
    id: created.id, version: created.version, assigneeId: member.user.id,
  }, owner.token)
  const working = await f.run('advanceTask', {
    id: assigned.id, version: assigned.version, status: 'IN_PROGRESS',
  }, member.token)
  const done = await f.run('advanceTask', {
    id: working.id, version: working.version, status: 'DONE',
  }, member.token)
  assert.equal(done.version, 4)
  assert.ok(done.completedAt)
  const board = await f.run('dashboard', {}, member.token)
  assert.equal(board.tasks[0].status, 'DONE')
  hasError(await f.gql('assignTask', { id: done.id, version: done.version, assigneeId: null }, owner.token),
    'CONFLICT')
})

test('участник меняет только свою задачу, доска изолирована по семье', async () => {
  const f = fixture()
  const { owner, member } = await f.family()
  const other = await f.family('other')
  const task = await f.create(owner.token, owner.user.id)
  const { id, version } = task
  const update = { id, version, status: 'DONE' }
  hasError(await f.gql('advanceTask', update, member.token), 'FORBIDDEN')
  hasError(await f.gql('advanceTask', update, other.owner.token), 'NOT_FOUND')
  hasError(await f.gql('assignTask', { id, version, assigneeId: other.member.user.id }, owner.token), 'BAD_INPUT')
  hasError(await f.gql('assignTask', { id, version, assigneeId: member.user.id }, member.token), 'FORBIDDEN')
  hasError(await f.gql('createTask', { input: { title: 'Дело', dueDate: '2026-12-08' } }, member.token), 'FORBIDDEN')
  const { tasks } = await f.run('dashboard', {}, other.owner.token)
  assert.deepEqual(tasks, [])
})

test('недопустимые даты, переходы и запрос без сессии', async () => {
  const f = fixture()
  const { owner } = await f.family()
  hasError(await f.gql('dashboard', {}), 'UNAUTHENTICATED')
  hasError(await f.gql('createTask', { input: { title: 'Дело', dueDate: '2026-02-29' } }, owner.token),
    'BAD_INPUT')
  const row = await f.create(owner.token)
  const args = { id: row.id, version: row.version, status: 'DONE' }
  hasError(await f.gql('advanceTask', args, owner.token), 'BAD_INPUT')
  const assigned = await f.run('assignTask', { ...args, assigneeId: owner.user.id }, owner.token)
  hasError(await f.gql('advanceTask', { id: row.id, version: assigned.version, status: 'OPEN' }, owner.token),
    'CONFLICT')
})

test('параллельные обновления одной версии дают единственное изменение', async () => {
  const f = fixture()
  const { owner, member } = await f.family()
  const row = await f.create(owner.token, member.user.id)
  const patch = { id: row.id, version: row.version, status: 'DONE' }
  const results = await Promise.all(Array.from({ length: 8 }, () => f.gql('advanceTask', patch, member.token)))
  assert.equal(results.filter((value) => value.data?.advanceTask).length, 1)
  assert.equal(results.filter((value) => value.errors?.[0]?.extensions?.code === 'CONFLICT').length, 7)
  const current = (await f.run('dashboard', {}, owner.token)).tasks[0]
  assert.equal(current.version, row.version + 1)
  assert.equal(current.status, 'DONE')
})

test('рекомендация учитывает только назначенные активные задачи и стабильно решает ничью', async () => {
  const f = fixture()
  const { owner, member } = await f.family()
  await f.create(owner.token, owner.user.id)
  await f.create(owner.token)
  const { recommended } = await f.run('dashboard', {}, owner.token)
  assert.equal(recommended.member.id, member.user.id)
  assert.equal(recommended.activeCount, 0)
  const sameName = [{ id: 'b', name: 'Анна' }, { id: 'a', name: 'Анна' }]
  assert.equal(recommend(sameName, [{ assigneeId: 'a', status: 'DONE' }]).member.id, 'a')
})

test('GraphQL проверяет схему, веб-ресурсы и диагностика доступны', async () => {
  const { handler, gql } = fixture()
  assert.match((await gql(null, {}, null, '{ wrongField }')).errors[0].message, /Cannot query field/)
  const health = await handler(new Request('http://local/health'))
  assert.deepEqual(await health.json(), { ok: true })
  const call = makeTransport(async (url) => {
    if (url.hostname === 'tasks') throw new TypeError('connection unavailable')
    return Response.json({ ok: true })
  }, { identity: 'http://identity', tasks: 'http://tasks' }, 'key')
  const degraded = await gatewayService(call, 'key')(new Request('http://local/health'))
  assert.equal(degraded.status, 503)
  assert.equal((await degraded.json()).error.code, 'UNAVAILABLE')
  for (const path of ['/', '/styles.css', '/app.js', '/api.js', '/view.js']) {
    const response = await handler(new Request('http://local' + path))
    assert.equal(response.status, 200)
    assert.ok((await response.text()).length > 100)
  }
})

test('внутренний ключ и подпись сессии проверяются на сервере', async () => {
  const secret = 'test-secret'
  const handler = identityService(memoryRepositories().users, secret)
  const result = await handler(new Request('http://identity/family', { method: 'POST' }))
  assert.equal(result.status, 403)
  const token = makeToken({ id: 'user', homeId: 'home', role: 'MEMBER' }, secret, 1000)
  assert.equal(readActor('Bearer ' + token, secret, 1500).homeId, 'home')
  assert.throws(() => readActor('Bearer ' + token + 'A', secret, 1500), { code: 'UNAUTHENTICATED' })
  assert.throws(() => readActor('Bearer ' + token, secret, 8 * 3600 * 1000 + 2000),
    { code: 'UNAUTHENTICATED' })
})
