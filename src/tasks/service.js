import { randomUUID } from 'node:crypto'
import { requireValue } from '../shared/errors.js'
import { internalHandler } from '../shared/http.js'
import { Task } from './task.ts'

function titleAndDate({ title, dueDate }) {
  requireValue(typeof title === 'string' && title.trim().length > 0 && title.trim().length <= 100,
    'BAD_INPUT', 'Название должно содержать от 1 до 100 символов')
  const date = typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)
    ? new Date(dueDate + 'T00:00:00Z') : null
  requireValue(date && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === dueDate,
    'BAD_INPUT', 'Укажите корректный срок')
  return { title: title.trim(), dueDate }
}

const canOrganize = (actor) => requireValue(actor.role === 'ORGANIZER', 'FORBIDDEN', 'Действие доступно организатору')

export function taskService(tasks, internalKey) {
  async function create({ actor, input }) {
    canOrganize(actor)
    const row = {
      ...titleAndDate(input), id: randomUUID(), homeId: actor.homeId, createdBy: actor.id,
      assigneeId: input.assigneeId ?? null, status: 'OPEN', version: 1,
      createdAt: new Date().toISOString(), completedAt: null,
    }
    await tasks.insert(row)
    return row
  }

  async function change({ actor, id, version }, patch) {
    const row = await tasks.find(actor.homeId, id)
    requireValue(row, 'NOT_FOUND', 'Задача не найдена')
    requireValue(row.version === version, 'CONFLICT', 'Задача изменилась. Обновите список')
    const updated = await tasks.change(actor.homeId, id, version, patch(new Task(row)))
    requireValue(updated, 'CONFLICT', 'Задача изменилась. Обновите список')
    return updated
  }

  async function assign(args) {
    canOrganize(args.actor)
    return change(args, (task) => task.assign(args.assigneeId))
  }

  async function advance(args) {
    return change(args, (task) => task.advance(args.actor, args.status))
  }

  return internalHandler(internalKey, {
    '/list': ({ actor }) => tasks.byHome(actor.homeId),
    '/create': create, '/assign': assign, '/advance': advance,
  }, () => tasks.ready())
}
