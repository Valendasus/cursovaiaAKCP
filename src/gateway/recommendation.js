export function recommend(members, tasks) {
  const load = new Map(members.map(({ id }) => [id, 0]))
  for (const task of tasks) {
    if (task.status !== 'DONE' && load.has(task.assigneeId)) {
      load.set(task.assigneeId, load.get(task.assigneeId) + 1)
    }
  }
  return members.map((member) => ({ member, activeCount: load.get(member.id) }))
    .sort((a, b) => a.activeCount - b.activeCount ||
      a.member.name.localeCompare(b.member.name, 'ru') ||
      a.member.id.localeCompare(b.member.id))[0] ?? null
}
