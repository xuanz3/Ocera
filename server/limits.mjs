// Bound the number of live counters as well as each request window.
export function windowLimit({ budget, period = 60000, maxKeys = 4096, now = Date.now }) {
  const slots = new Map()
  return (key) => {
    const time = now()
    let slot = slots.get(key)
    if (!slot || time >= slot.until) {
      if (slots.size >= maxKeys) {
        for (const [id, item] of slots) if (time >= item.until) slots.delete(id)
        if (slots.size >= maxKeys) return false
      }
      slot = { used: 0, until: time + period }
      slots.set(key, slot)
    }
    return ++slot.used <= budget
  }
}
