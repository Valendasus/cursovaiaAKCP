export const get = (id) => document.getElementById(id)
export const statusNames = { OPEN: 'К выполнению', IN_PROGRESS: 'В работе', DONE: 'Готово' }
const symbols = { OPEN: '○', IN_PROGRESS: '◔', DONE: '✓' }

function element(tag, className, value) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (value !== undefined) node.textContent = value
  return node
}

function button(label, handler) {
  const item = element('button', 'quiet', label)
  item.type = 'button'
  item.addEventListener('click', () => handler(item))
  return item
}

export function dateKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((number) => String(number).padStart(2, '0')).join('-')
}

const dateShort = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' })
const dateLong = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })
const late = (task) => task.status !== 'DONE' && task.dueDate < dateKey()

export function renderBoard(data, actions) {
  const { family, tasks, actorId, recommended } = data
  const actor = family.members.find((member) => member.id === actorId)
  const organizer = actor.role === 'ORGANIZER'
  const open = tasks.filter(({ status }) => status === 'OPEN').length
  const active = tasks.filter(({ status }) => status === 'IN_PROGRESS').length
  const done = tasks.length - open - active
  get('account-name').textContent = actor.name
  get('today').textContent = dateLong.format(new Date())
  get('family-name').textContent = family.name
  get('summary').textContent = 'Общая доска домашних дел'
  get('open-count').textContent = open
  get('working-count').textContent = active
  get('done-count').textContent = done
  get('add-task').hidden = !organizer
  get('invite').hidden = !family.invite
  get('invite-code').textContent = family.invite ?? ''
  get('recommendation').hidden = !recommended
  if (recommended) {
    get('recommended-name').textContent = recommended.member.name
    get('recommended-load').textContent = 'Активных дел: ' + recommended.activeCount
  }

  const members = new Map(family.members.map((member) => [member.id, member]))
  get('members').replaceChildren(...family.members.map((member) => {
    const row = element('li', 'member')
    const names = element('span', 'member-text')
    names.append(element('strong', '', member.name), element('small', '',
      member.role === 'ORGANIZER' ? 'Организатор' : 'Участник'))
    const load = tasks.filter((task) => task.assigneeId === member.id && task.status !== 'DONE').length
    row.append(element('span', 'avatar', [...member.name][0].toUpperCase()), names,
      element('span', 'member-load', String(load)))
    row.lastChild.setAttribute('aria-label', 'Активных дел: ' + load)
    return row
  }))

  const predicates = {
    all: () => true, mine: (task) => task.assigneeId === actorId,
    open: (task) => task.status !== 'DONE', done: (task) => task.status === 'DONE', late,
  }
  const visible = tasks.filter(predicates[get('task-filter').value])
  get('tasks').replaceChildren(...(visible.length ? visible.map((task) => {
    const item = element('article', 'card task')
    item.dataset.status = task.status
    const mark = element('span', 'task-mark', symbols[task.status])
    mark.setAttribute('aria-hidden', 'true')
    const content = element('div', '')
    const date = dateShort.format(new Date(task.dueDate + 'T12:00:00'))
    const meta = element('div', 'task-meta')
    meta.append(element('span', '', statusNames[task.status]),
      element('span', '', members.get(task.assigneeId)?.name ?? 'Без исполнителя'),
      element('span', late(task) ? 'late' : '', late(task) ? 'Просрочено · ' + date : 'Срок · ' + date))
    content.append(element('h3', '', task.title), meta)
    const controls = element('div', 'task-actions')
    if (task.status !== 'DONE') {
      if (organizer) controls.append(button('Назначить', () => actions.edit(task)))
      if (task.assigneeId && (organizer || task.assigneeId === actorId)) {
        if (task.status === 'OPEN') {
          controls.append(button('В работу', (item) => actions.advance(task, 'IN_PROGRESS', item)))
        }
        controls.append(button('Готово', (item) => actions.advance(task, 'DONE', item)))
      }
    }
    item.append(mark, content, controls)
    return item
  }) : [element('p', 'card empty', tasks.length ? 'Подходящих дел нет' : 'Список домашних дел пока пуст')]))
}
