import 'fake-indexeddb/auto'
import { it, expect, vi } from 'vitest'
import { createStore } from '../packages/shared/store.js'
import {
  memoryStorage,
  hybridStorage,
  indexedDBStorage,
  remoteStorage,
  localStorageAdapter,
} from '../packages/shared/storage.js'
it('serializes writes, rolls back rejected changes and isolates listeners', async () => {
  const storage = memoryStorage({ n: 2 })
  vi.spyOn(storage, 'save').mockRejectedValueOnce(Error('disk'))
  const onError = vi.fn()
  const s = createStore({ n: 0 }, { storage, optimistic: true, onError })
  await s.ready
  const off = s.subscribe(() => {
    throw Error('view')
  })
  const results = await Promise.allSettled([s.change((d) => d.n++), s.change((d) => (d.n += 2))])
  expect(results[0].status).toBe('rejected')
  off()
  expect(s.getSnapshot().n).toBe(4)
  expect(onError).toHaveBeenCalledTimes(3)
  await s.reload()
  expect(Object.isFrozen(s.getSnapshot())).toBe(true)
})
it('round trips IDB and local storage', async () => {
  const map = new Map()
  for (const storage of [
    indexedDBStorage('key'),
    localStorageAdapter('key', { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }),
  ]) {
    expect(await storage.load()).toBe(null)
    await storage.save({ x: 'hi' })
    expect(await storage.load()).toEqual({ x: 'hi' })
  }
})
it('checks remote revisions and allows offline reads only', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ x: 1 }, { headers: { etag: 'v1' } }))
    .mockResolvedValueOnce(new Response(null, { status: 412 }))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
  const s = hybridStorage({
    remote: remoteStorage({ endpoint: '/api', fetch: request }),
    local: memoryStorage(),
  })
  await s.load()
  await expect(s.save({})).rejects.toThrow('412')
  expect(request.mock.calls[1][1].headers.get('if-match')).toBe('v1')
  expect(await s.load()).toEqual({ x: 1 })
  await expect(s.save({})).rejects.toThrow('Offline')
  await expect(s.load()).rejects.toThrow('403')
})
