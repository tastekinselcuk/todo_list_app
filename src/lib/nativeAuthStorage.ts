// SDK-compatible async storage. The platform bridge is intentionally the only
// storage backend on native: missing/locked keys or failures never fall through
// to Web Storage, IndexedDB or memory. Values are never logged.
export interface NativeAuthPlugin {
  getItem(options: { key: string }): Promise<{ value: string | null }>
  setItem(options: { key: string; value: string }): Promise<void>
  removeItem(options: { key: string }): Promise<void>
}

export function createNativeAuthStorage(plugin: NativeAuthPlugin, primaryKey: string) {
  // Failed mutation fences an older value within this process. Native storage
  // also attempts to delete the old record when a replacement fails.
  const fenced = new Set<string>()
  let available = false
  let queue: Promise<unknown> = Promise.resolve()
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = queue.then(operation)
    queue = next.catch(() => undefined)
    return next
  }
  function validate(key: string) {
    const suffix = key.startsWith(primaryKey) ? key.slice(primaryKey.length) : ''
    if (key !== primaryKey && !['-code-verifier', '-user', '-flows-code-verifier', '-native-pending-flow', '-native-recovery', '-native-push'].includes(suffix) && !/^-flow-[a-zA-Z0-9_-]{8,64}-code-verifier$/.test(suffix))
      throw Error('AUTH_STORAGE_KEY_INVALID')
  }
  function unavailable(key: string) {
    if (key === primaryKey) available = false
    return Error('AUTH_STORAGE_UNAVAILABLE')
  }
  return {
    get persistence() { return available ? 'native-secure' as const : 'unavailable' as const },
    get persistent() { return available },
    getItem(key: string): Promise<string | null> {
      return serial(async () => {
        validate(key)
        if (fenced.has(key)) throw unavailable(key)
        try {
          const result = await plugin.getItem({ key })
          if (!(result.value === null || typeof result.value === 'string')) throw unavailable(key)
          if (key === primaryKey) available = true
          return result.value
        } catch { throw unavailable(key) }
      })
    },
    setItem(key: string, value: string): Promise<void> {
      return serial(async () => {
        validate(key)
        try {
          await plugin.setItem({ key, value })
          fenced.delete(key)
          if (key === primaryKey) available = true
        } catch {
          fenced.add(key)
          try { await plugin.removeItem({ key }) } catch { /* Storage unavailable; remain fenced. */ }
          throw unavailable(key)
        }
      })
    },
    removeItem(key: string): Promise<void> {
      return serial(async () => {
        validate(key)
        fenced.add(key)
        try {
          await plugin.removeItem({ key })
          fenced.delete(key)
          if (key === primaryKey) available = true
        } catch { throw unavailable(key) }
      })
    },
  }
}
