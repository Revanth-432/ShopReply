export function groupAppointments(records, now) {
  const groups = { Pending: [], Confirmed: [], history: [] }
  for (const item of records) {
    const upcoming = Date.parse(item.preferredAt) > now
    const active = item.status === 'Pending' || item.status === 'Confirmed'
    groups[upcoming && active ? item.status : 'history'].push(item)
  }
  const byTime = (a,b) => Date.parse(a.preferredAt) - Date.parse(b.preferredAt)
  groups.Pending.sort(byTime)
  groups.Confirmed.sort(byTime)
  groups.history.sort((a,b) => byTime(b,a))
  return groups
}

export function catalogueView(items, type, visibility, search, sort) {
  const visible = items.filter(item => {
    const access = item.customerVisible ? 'customers' : item.published ? 'agent' : 'draft'
    return (!type || item.type === type) && (!visibility || visibility === access) &&
      (item.name + ' ' + item.description).toLowerCase().includes(search.trim().toLowerCase())
  })
  if (sort) visible.sort((a,b) => (a.pricePaise - b.pricePaise) * Number(sort))
  return visible
}
