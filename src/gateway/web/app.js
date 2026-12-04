import { send } from './api.js'
import { get, dateKey, renderBoard } from './view.js'

let token = sessionStorage.getItem('home.session')
let dashboard
let mode = 'login'
let editedTask = null
const authForm = get('auth-form')
const taskForm = get('task-form')
const dialog = get('editor')
const field = (form, name) => form.elements.namedItem(name)

function notice(message, error = false, inDialog = false) {
  const box = get(inDialog ? 'editor-error' : 'notice')
  box.textContent = message
  box.hidden = !message
  box.classList.toggle('error', error)
}

function authorize(nextToken) {
  token = nextToken
  if (token) sessionStorage.setItem('home.session', token)
  else {
    sessionStorage.removeItem('home.session')
    dashboard = undefined
    get('auth').hidden = false
    get('board').hidden = true
    get('account').hidden = true
    get('task-filter').value = 'all'
    get('members').replaceChildren()
    get('tasks').replaceChildren()
    get('invite-code').textContent = ''
  }
}

async function refresh() {
  const session = token
  const response = await send('dashboard', {}, session)
  if (session !== token) return
  dashboard = response
  renderBoard(dashboard, { edit, advance })
  get('auth').hidden = true
  get('account').hidden = false
  get('board').hidden = false
}

async function report(error, inDialog = false) {
  if (error.code === 'UNAUTHENTICATED' && token) {
    authorize(null)
    dialog.close()
    inDialog = false
  }
  notice(error.message, true, inDialog)
  if (error.code === 'CONFLICT' && token) {
    try {
      await refresh()
      if (inDialog && editedTask) {
        const item = dashboard.tasks.find(({ id }) => id === editedTask.id)
        if (item && item.status !== 'DONE') {
          editedTask = item
        } else {
          dialog.close()
          notice('Задача закрыта или недоступна', true)
        }
      }
    } catch (refreshError) {
      notice(refreshError.message, true, inDialog)
    }
  }
}

function setMode(nextMode) {
  mode = nextMode
  const title = { login: 'Войти в семью', create: 'Создать семью', join: 'Присоединиться к семье' }
  get('auth-title').textContent = title[mode]
  get('auth-submit').textContent = { login: 'Войти', create: 'Создать', join: 'Присоединиться' }[mode]
  for (const [key, name, visible] of [
    ['name-field', 'name', mode !== 'login'], ['home-field', 'homeName', mode === 'create'],
    ['invite-field', 'invite', mode === 'join'],
  ]) {
    get(key).hidden = !visible
    field(authForm, name).disabled = !visible
    field(authForm, name).required = visible
  }
  field(authForm, 'password').autocomplete = mode === 'login' ? 'current-password' : 'new-password'
  document.querySelectorAll('[data-mode]').forEach((item) => {
    item.setAttribute('aria-pressed', String(item.dataset.mode === mode))
  })
  notice('')
}

document.querySelectorAll('[data-mode]').forEach((item) => {
  item.addEventListener('click', () => setMode(item.dataset.mode))
})
setMode('login')

async function handle(button, run, inDialog = false) {
  if (button.disabled) return
  notice('', false, inDialog)
  button.disabled = true
  try {
    await run()
  } catch (error) {
    await report(error, inDialog)
  } finally {
    button.disabled = false
  }
}

authForm.addEventListener('submit', (event) => {
  event.preventDefault()
  handle(event.submitter, async () => {
    const input = Object.fromEntries(new FormData(authForm))
    const session = await send(mode === 'login' ? 'login' : 'register', { input })
    authForm.reset()
    authorize(session.token)
    await refresh()
  })
})

get('logout').addEventListener('click', () => {
  authorize(null)
  setMode('login')
  authForm.reset()
})
get('task-filter').addEventListener('change', () => renderBoard(dashboard, { edit, advance }))
get('add-task').addEventListener('click', () => edit(null))
get('close-dialog').addEventListener('click', () => dialog.close())
get('copy-code').addEventListener('click', () => {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(dashboard.family.invite)
      .then(() => notice('Код скопирован'), () => notice('Выделите и скопируйте код вручную', true))
  } else notice('Выделите и скопируйте код вручную', true)
})

function edit(task) {
  editedTask = task
  get('editor-title').textContent = task ? 'Назначить исполнителя' : 'Новое дело'
  for (const [key, name] of [['title-field', 'title'], ['date-field', 'dueDate']]) {
    get(key).hidden = Boolean(task)
    field(taskForm, name).disabled = Boolean(task)
  }
  field(taskForm, 'title').value = ''
  field(taskForm, 'dueDate').value = dateKey()
  const assignee = field(taskForm, 'assigneeId')
  const empty = new Option('Без исполнителя', '')
  empty.disabled = task?.status === 'IN_PROGRESS'
  assignee.replaceChildren(empty, ...dashboard.family.members.map(({ id, name }) => new Option(name, id)))
  assignee.value = task?.assigneeId ?? ''
  const choice = get('use-recommendation')
  choice.hidden = !dashboard.recommended
  choice.textContent = 'Выбрать: ' + (dashboard.recommended?.member.name ?? '')
  notice('', false, true)
  dialog.showModal()
}

get('use-recommendation').addEventListener('click', () => {
  field(taskForm, 'assigneeId').value = dashboard.recommended.member.id
})

taskForm.addEventListener('submit', (event) => {
  event.preventDefault()
  handle(event.submitter, async () => {
    const data = Object.fromEntries(new FormData(taskForm))
    const assigneeId = data.assigneeId || null
    const id = editedTask?.id
    if (id) await send('assignTask', { id, version: editedTask.version, assigneeId }, token)
    else await send('createTask', { input: { ...data, assigneeId } }, token)
    dialog.close()
    try {
      await refresh()
      notice(id ? 'Исполнитель обновлён' : 'Дело добавлено')
    } catch (error) {
      await report(error)
    }
  }, true)
})

function advance({ id, version }, status, button) {
  handle(button, async () => {
    await send('advanceTask', { id, version, status }, token)
    await refresh()
    notice(status === 'DONE' ? 'Дело выполнено' : 'Дело взято в работу')
  })
}

if (token) refresh().catch((error) => report(error))
