import { readFile } from 'node:fs/promises'
import { buildSchema, graphql, GraphQLError } from 'graphql'
import { AppError, requireValue } from '../shared/errors.js'
import { json, onError, readJson } from '../shared/http.js'
import { makeToken, readActor } from '../shared/security.js'
import { recommend } from './recommendation.js'

const schema = buildSchema(await readFile(new URL('schema.graphql', import.meta.url), 'utf8'))
const prefix = new URL('web/', import.meta.url)
const assets = {
  '/': ['index.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/view.js': ['view.js', 'text/javascript'],
  '/api.js': ['api.js', 'text/javascript'],
}

export function gatewayService(call, sessionSecret) {
  const identity = (path, data) => call('identity', path, data)
  const tasks = (path, data) => call('tasks', path, data)

  async function session(path, input) {
    const user = await identity(path, input)
    return { token: makeToken(user, sessionSecret), user }
  }

  async function validateAssignee(actor, id) {
    requireValue(actor.role === 'ORGANIZER', 'FORBIDDEN', 'Действие доступно организатору')
    if (id != null) await identity('/member', { actor, id })
  }

  const rootValue = {
    register: ({ input }) => session('/register', input),
    login: ({ input }) => session('/login', input),
    dashboard: async (_, { actor: getActor }) => {
      const actor = getActor()
      const [family, list] = await Promise.all([identity('/family', { actor }), tasks('/list', { actor })])
      return {
        actorId: actor.id, family, tasks: list,
        recommended: actor.role === 'ORGANIZER' ? recommend(family.members, list) : null,
      }
    },
    createTask: async ({ input }, context) => {
      const actor = context.actor()
      await validateAssignee(actor, input.assigneeId)
      return tasks('/create', { actor, input })
    },
    assignTask: async (args, context) => {
      const actor = context.actor()
      await validateAssignee(actor, args.assigneeId)
      return tasks('/assign', { ...args, actor })
    },
    advanceTask: (args, context) => tasks('/advance', { ...args, actor: context.actor() }),
  }

  return async (request) => {
    try {
      const path = new URL(request.url).pathname
      if (path === '/health' && request.method === 'GET') {
        await Promise.all([call('identity', '/health'), call('tasks', '/health')])
        return json({ ok: true })
      }
      if (path === '/graphql' && request.method === 'POST') {
        const { query, variables, operationName } = await readJson(request)
        requireValue(typeof query === 'string' && query.length <= 8000,
          'BAD_INPUT', 'Ожидается строка GraphQL до 8000 символов')
        const result = await graphql({
          schema, source: query, rootValue, variableValues: variables, operationName,
          contextValue: { actor: () => readActor(request.headers.get('authorization'), sessionSecret) },
        })
        if (result.errors) {
          result.errors = result.errors.map((error) => {
            const cause = error.originalError
            const options = { nodes: error.nodes, path: error.path }
            if (cause instanceof AppError) {
              return new GraphQLError(cause.message, { ...options, extensions: { code: cause.code } })
            }
            if (!cause) return error
            console.error(cause)
            return new GraphQLError('Сервис временно недоступен', {
              ...options, extensions: { code: 'UNAVAILABLE' },
            })
          })
        }
        return json(result)
      }
      if (request.method === 'GET' && Object.hasOwn(assets, path)) {
        const [file, type] = assets[path]
        return new Response(await readFile(new URL(file, prefix)), { headers: {
          'Content-Type': type + '; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
          'Referrer-Policy': 'no-referrer',
        } })
      }
      return json({ error: { code: 'NOT_FOUND', message: 'Страница не найдена' } }, 404)
    } catch (error) {
      return onError(error)
    }
  }
}
