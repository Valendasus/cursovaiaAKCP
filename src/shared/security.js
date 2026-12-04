import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { requireValue } from './errors.js'

const derive = promisify(scrypt)
const ttl = 8 * 60 * 60

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = await derive(password, salt, 64)
  return salt + ':' + hash.toString('hex')
}

export async function verifyPassword(password, stored) {
  const salt = stored?.split(':')[0] ?? '00000000000000000000000000000000'
  const actual = await hashPassword(password, salt)
  return Boolean(stored && sameSecret(actual, stored))
}

export function sameSecret(actual, expected) {
  const left = Buffer.from(actual ?? '')
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

function signature(payload, secret) {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

export function makeToken(user, secret, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({
    sub: user.id, home: user.homeId, role: user.role, exp: Math.floor(now / 1000) + ttl,
  })).toString('base64url')
  return payload + '.' + signature(payload, secret)
}

export function readActor(authorization, secret, now = Date.now()) {
  const match = /^Bearer ([\w-]+)\.([\w-]+)$/.exec(authorization ?? '')
  const message = 'Войдите в учётную запись'
  requireValue(match && sameSecret(match[2], signature(match[1], secret)),
    'UNAUTHENTICATED', message)
  const claims = JSON.parse(Buffer.from(match[1], 'base64url').toString())
  requireValue(claims.exp > Math.floor(now / 1000), 'UNAUTHENTICATED', 'Сессия истекла')
  return { id: claims.sub, homeId: claims.home, role: claims.role }
}
