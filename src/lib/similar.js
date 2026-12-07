// Finds names that are probably the same thing written differently:
// "Manpalo farms" / "Manpalo Farm", "Agyapomah" / "Aygapomah chop Bar",
// "LC-20261106675" / "LC-20261106-675".

export function levenshtein(a, b) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

const alnum = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const singular = (s) => s.replace(/s$/, '')
const firstWord = (s) => alnum(String(s ?? '').trim().split(/\s+/)[0])

// Why two names look like the same thing, or null.
export function sameThingReason(a, b, kind) {
  const ka = alnum(a)
  const kb = alnum(b)
  if (!ka || !kb) return null
  if (ka === kb) return 'Same letters, different spacing or punctuation'
  if (kind === 'batch') {
    if (levenshtein(ka, kb) <= 2) return 'Batch codes differ by one or two characters'
    return null
  }
  if (singular(ka) === singular(kb)) return 'Same name, singular and plural'
  const short = ka.length <= kb.length ? ka : kb
  const long = short === ka ? kb : ka
  if (short.length >= 5 && long.startsWith(short)) return 'One name is the start of the other'
  if (Math.min(ka.length, kb.length) >= 5 && levenshtein(ka, kb) <= 2) return 'Spelling differs by one or two letters'
  const fa = firstWord(a)
  const fb = firstWord(b)
  if (fa.length >= 5 && fb.length >= 5 && levenshtein(fa, fb) <= 2) return 'First word spelled almost the same'
  return null
}

// items: [{ id, name }] → [{ a, b, reason }]
export function similarPairs(items, kind) {
  const out = []
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const reason = sameThingReason(items[i].name, items[j].name, kind)
      if (reason) out.push({ a: items[i], b: items[j], reason })
    }
  }
  return out
}
