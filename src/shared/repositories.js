import { AppError } from './errors.js'

export function memoryRepositories() {
  const users = new Map()
  const tasks = new Map()
  const list = (map, homeId) => Array.from(map.values()).filter((item) => item.homeId === homeId)
  const userRows = (homeId) => list(users, homeId)
  return {
    users: {
      ready: async () => {},
      async insert(user) {
        if ([...users.values()].some((row) => row.email === user.email)) {
          throw new AppError('CONFLICT', 'Эта почта уже используется')
        }
        users.set(user.id, user)
      },
      findEmail: async (email) => [...users.values()].find((row) => row.email === email),
      findInvite: async (invite) => [...users.values()].find((row) => row.invite === invite),
      findOrganizer: async (homeId) => userRows(homeId).find((row) => row.role === 'ORGANIZER'),
      findMember: async (homeId, id) => userRows(homeId).find((row) => row.id === id),
      byHome: async (homeId) => userRows(homeId),
    },
    tasks: {
      ready: async () => {},
      insert: async (row) => { tasks.set(row.id, row) },
      byHome: async (homeId) => list(tasks, homeId).sort((a, b) =>
        a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id)),
      async find(homeId, id) {
        const row = tasks.get(id)
        return row?.homeId === homeId ? row : null
      },
      async change(homeId, id, version, patch) {
        const row = tasks.get(id)
        if (row?.homeId !== homeId || row.version !== version) return null
        const updated = { ...row, ...patch, version: version + 1 }
        tasks.set(id, updated)
        return updated
      },
    },
  }
}

export async function mongoRepository(kind, uri) {
  const { MongoClient } = await import('../../deploy/mongo-driver/index.js')
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 2500 })
  try {
    await client.connect()
    const db = client.db(kind === 'identity' ? 'home_identity' : 'home_tasks')
    const rows = db.collection(kind === 'identity' ? 'users' : 'tasks')
    const ready = () => db.command({ ping: 1 })
    const close = () => client.close()
    await rows.createIndex({ id: 1 }, { unique: true })

    if (kind === 'identity') {
      await rows.createIndex({ email: 1 }, { unique: true })
      await rows.createIndex({ invite: 1 }, { unique: true, sparse: true })
      await rows.createIndex({ homeId: 1, role: 1 })
      return {
        ready, close,
        async insert(row) {
          try {
            await rows.insertOne(row)
          } catch (error) {
            if (error.code === 11000) throw new AppError('CONFLICT', 'Учётная запись уже существует')
            throw error
          }
        },
        findEmail: (email) => rows.findOne({ email }),
        findInvite: (invite) => rows.findOne({ invite }),
        findOrganizer: (homeId) => rows.findOne({ homeId, role: 'ORGANIZER' }),
        findMember: (homeId, id) => rows.findOne({ homeId, id }),
        byHome: (homeId) => rows.find({ homeId }).toArray(),
      }
    }
    await rows.createIndex({ homeId: 1, dueDate: 1, id: 1 })
    return {
      ready, close,
      insert: (row) => rows.insertOne(row),
      byHome: (homeId) => rows.find({ homeId }).sort({ dueDate: 1, id: 1 }).toArray(),
      find: (homeId, id) => rows.findOne({ homeId, id }),
      change: (homeId, id, version, patch) => rows.findOneAndUpdate(
        { homeId, id, version }, { $set: patch, $inc: { version: 1 } }, { returnDocument: 'after' },
      ),
    }
  } catch (error) {
    await client.close()
    throw error
  }
}
