import { requireValue } from '../shared/errors.js'

type Status = 'OPEN' | 'IN_PROGRESS' | 'DONE'
type Actor = Readonly<{ id: string; role: 'ORGANIZER' | 'MEMBER' }>
type TaskState = Readonly<{ status: Status; assigneeId: string | null }>

const transitions: Readonly<Record<Status, readonly Status[]>> = {
  OPEN: ['IN_PROGRESS', 'DONE'],
  IN_PROGRESS: ['DONE'],
  DONE: [],
}

export class Task {
  readonly #state: TaskState

  constructor({ status, assigneeId }: TaskState) {
    this.#state = { status, assigneeId }
  }

  assign(assigneeId: string | null = null) {
    requireValue(
      this.#state.status !== 'DONE',
      'CONFLICT', 'Выполненная задача закрыта',
    )
    requireValue(
      this.#state.status !== 'IN_PROGRESS' || assigneeId,
      'BAD_INPUT', 'Задаче в работе нужен исполнитель',
    )
    return { assigneeId }
  }

  advance(actor: Actor, status: Status) {
    const { assigneeId, status: currentStatus } = this.#state
    requireValue(
      actor.role === 'ORGANIZER' || assigneeId === actor.id,
      'FORBIDDEN', 'Статус меняет исполнитель или организатор',
    )
    requireValue(assigneeId, 'BAD_INPUT', 'Сначала назначьте исполнителя')
    requireValue(
      transitions[currentStatus].includes(status),
      'CONFLICT', 'Недопустимый переход статуса',
    )
    return {
      status,
      completedAt: status === 'DONE' ? new Date().toISOString() : null,
    }
  }
}
