import { supabase } from './supabase'

// Small in-memory cache for dropdown lists and suggestions, so each list loads once per visit.
const cache = new Map()
const listeners = new Set()

export function onRefsChanged(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function invalidateTable(table) {
  for (const key of cache.keys()) if (key.startsWith(`${table}|`)) cache.delete(key)
  listeners.forEach((fn) => fn(table))
}

export async function loadRefOptions(ref) {
  const key = `${ref.table}|ref|${JSON.stringify(ref.filter || {})}|${ref.columns || ''}`
  if (cache.has(key)) return cache.get(key)
  const promise = (async () => {
    let q = supabase.from(ref.table).select(ref.columns || `id, ${ref.labelField}`).limit(2000)
    for (const [col, val] of Object.entries(ref.filter || {})) {
      q = Array.isArray(val) ? q.in(col, val) : q.eq(col, val)
    }
    q = q.order(ref.order?.column || ref.labelField, { ascending: ref.order?.ascending ?? true })
    const { data, error } = await q
    if (error) {
      cache.delete(key)
      throw error
    }
    return data || []
  })()
  cache.set(key, promise)
  return promise
}

// Distinct earlier values of one column, newest first, for "suggest" fields.
export async function loadSuggestions(table, column) {
  const key = `${table}|suggest|${column}`
  if (cache.has(key)) return cache.get(key)
  const promise = (async () => {
    const { data, error } = await supabase
      .from(table)
      .select(column)
      .not(column, 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000)
    if (error) {
      cache.delete(key)
      return []
    }
    const seen = new Set()
    const out = []
    for (const row of data || []) {
      const v = String(row[column]).trim()
      const k = v.toLowerCase()
      if (v && !seen.has(k)) {
        seen.add(k)
        out.push(v)
      }
    }
    return out
  })()
  cache.set(key, promise)
  return promise
}
