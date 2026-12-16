export interface StorageAdapter<S> {
  load(): Promise<S | null>
  save(value: S): Promise<void>
}
export function memoryStorage<S>(initial: S | null = null): StorageAdapter<S> {
  let data = structuredClone(initial)
  return {
    async load() {
      return structuredClone(data)
    },
    async save(value) {
      data = structuredClone(value)
    },
  }
}
export function localStorageAdapter<S>(
  key: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): StorageAdapter<S> {
  return {
    async load() {
      return JSON.parse(storage.getItem(key) ?? 'null')
    },
    async save(value) {
      storage.setItem(key, JSON.stringify(value))
    },
  }
}
export function indexedDBStorage<S>(key: string, database = 'headless-kit'): StorageAdapter<S> {
  function transaction(write: boolean, value?: S): Promise<S | null> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('snapshots')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const db = request.result
        try {
          const tx = db.transaction('snapshots', write ? 'readwrite' : 'readonly')
          const store = tx.objectStore('snapshots')
          const op = write ? store.put(value, key) : store.get(key)
          tx.oncomplete = () => resolve(write ? null : (op.result ?? null))
          tx.onabort = () => reject(tx.error ?? op.error)
        } catch (error) {
          reject(error)
        } finally {
          db.close()
        }
      }
    })
  }
  return {
    load: () => transaction(false),
    async save(value) {
      await transaction(true, value)
    },
  }
}
export interface RemoteOptions {
  endpoint: string
  fetch?: typeof fetch
  headers?: HeadersInit
}
export function remoteStorage<S>(opts: RemoteOptions): StorageAdapter<S> {
  let etag: string | null = null
  const request = opts.fetch ?? globalThis.fetch
  return {
    async load() {
      const res = await request(opts.endpoint, { headers: opts.headers, cache: 'no-store' })
      if (res.status === 404) {
        etag = null
        return null
      }
      if (!res.ok) throw new Error('Load failed: ' + res.status)
      etag = res.headers.get('etag')
      return await res.json()
    },
    async save(value) {
      const headers = new Headers(opts.headers)
      headers.set('Content-Type', 'application/json')
      if (etag) headers.set('If-Match', etag)
      const res = await request(opts.endpoint, { method: 'PUT', body: JSON.stringify(value), headers })
      if (!res.ok) throw new Error('Save failed: ' + res.status)
      etag = res.headers.get('etag')
    },
  }
}
// Only fall back on network loss. Never use the cache to bypass a server rejection.
export function hybridStorage<S>({
  local,
  remote,
  onCacheError,
}: {
  local: StorageAdapter<S>
  remote: StorageAdapter<S>
  onCacheError?: (error: unknown) => void
}): StorageAdapter<S> {
  let offline = false
  async function cache(data: S) {
    try {
      await local.save(data)
    } catch (error) {
      onCacheError?.(error)
    }
  }
  return {
    async load() {
      let data: S | null
      try {
        data = await remote.load()
      } catch (error) {
        if (!(error instanceof TypeError)) throw error
        offline = true
        const cached = await local.load()
        if (cached === null) throw error
        return cached
      }
      offline = false
      if (data !== null) await cache(data)
      return data
    },
    async save(value) {
      if (offline) throw new Error('Offline snapshot is read-only. Reload before writing.')
      await remote.save(value)
      await cache(value)
    },
  }
}
