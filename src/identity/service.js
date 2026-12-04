import { randomBytes, randomUUID } from 'node:crypto'
import { requireValue } from '../shared/errors.js'
import { hashPassword, verifyPassword } from '../shared/security.js'
import { internalHandler } from '../shared/http.js'

export function identityService(users, internalKey) {
  async function organizer(homeId) {
    const owner = await users.findOrganizer(homeId)
    requireValue(owner, 'NOT_FOUND', 'Семья не найдена')
    return owner
  }

  function credentials(data) {
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : ''
    requireValue(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      'BAD_INPUT', 'Укажите корректную электронную почту')
    requireValue(typeof data.password === 'string' && data.password.length >= 8 && data.password.length <= 128,
      'BAD_INPUT', 'Пароль должен содержать от 8 до 128 символов')
    return { email, password: data.password }
  }

  function displayText(value, max, message) {
    requireValue(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max,
      'BAD_INPUT', message)
    return value.trim()
  }

  function publicUser(user) {
    return { id: user.id, name: user.name, role: user.role, homeId: user.homeId }
  }

  async function register(data) {
    const { email, password } = credentials(data)
    const name = displayText(data.name, 50, 'Укажите имя до 50 символов')
    const joining = typeof data.invite === 'string' && Boolean(data.invite.trim())
    requireValue(Boolean(data.homeName?.trim()) !== joining,
      'BAD_INPUT', 'Введите название семьи или код приглашения')
    const user = { id: randomUUID(), name, email }
    if (joining) {
      const invite = data.invite.trim().toUpperCase()
      const owner = /^[A-F0-9]{16}$/.test(invite) && await users.findInvite(invite)
      requireValue(owner, 'NOT_FOUND', 'Приглашение не найдено')
      Object.assign(user, { homeId: owner.homeId, role: 'MEMBER' })
    } else {
      Object.assign(user, {
        homeName: displayText(data.homeName, 60, 'Укажите название семьи до 60 символов'),
        homeId: randomUUID(), role: 'ORGANIZER', invite: randomBytes(8).toString('hex').toUpperCase(),
      })
    }
    user.passwordHash = await hashPassword(password)
    await users.insert(user)
    return publicUser(user)
  }

  async function login(data) {
    const { email, password } = credentials(data)
    const user = await users.findEmail(email)
    requireValue(await verifyPassword(password, user?.passwordHash), 'UNAUTHENTICATED', 'Неверная почта или пароль')
    return publicUser(user)
  }

  async function family({ actor }) {
    const owner = await organizer(actor.homeId)
    const members = (await users.byHome(actor.homeId)).map(publicUser)
    return {
      id: owner.homeId, name: owner.homeName, members,
      invite: owner.id === actor.id ? owner.invite : null,
    }
  }

  async function member({ actor, id }) {
    const item = await users.findMember(actor.homeId, id)
    requireValue(item, 'BAD_INPUT', 'Исполнитель должен состоять в вашей семье')
    return publicUser(item)
  }

  return internalHandler(internalKey, {
    '/register': register, '/login': login, '/family': family, '/member': member,
  }, () => users.ready())
}
