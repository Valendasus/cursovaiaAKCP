const fields = 'id title dueDate status assigneeId version createdAt completedAt'
const account = 'token user { id name role homeId }'

export const queries = {
  login: 'mutation ($input: LoginInput!) { login(input: $input) { ' + account + ' } }',
  register: 'mutation ($input: RegisterInput!) { register(input: $input) { ' + account + ' } }',
  dashboard: '{ dashboard { actorId family { id name invite members { id name role } } tasks { ' +
    fields + ' } recommended { member { id name } activeCount } } }',
  createTask: 'mutation ($input: TaskInput!) { createTask(input: $input) { ' + fields + ' } }',
  assignTask: 'mutation ($id: ID!, $version: Int!, $assigneeId: ID) { ' +
    'assignTask(id: $id, version: $version, assigneeId: $assigneeId) { ' + fields + ' } }',
  advanceTask: 'mutation ($id: ID!, $version: Int!, $status: TaskStatus!) { ' +
    'advanceTask(id: $id, version: $version, status: $status) { ' + fields + ' } }',
}

export async function send(operation, variables, token) {
  let payload
  try {
    const response = await fetch('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify({ query: queries[operation], variables }),
      signal: AbortSignal.timeout(8000),
    })
    payload = await response.json()
  } catch {
    throw new Error('Нет связи с сервером. Проверьте подключение и повторите действие')
  }
  const error = payload.errors?.[0] ?? payload.error
  if (error) throw Object.assign(new Error(error.message), { code: error.extensions?.code ?? error.code })
  return payload.data[operation]
}
