import { expect, it, vi } from 'vitest'
import { playlistAction } from '../examples/playlist.js'
import { createAgent } from '../packages/agent/index.js'
it('lets the host pick real songs and commit exactly the confirmed preview', async () => {
  const save = vi.fn(async () => ({ id: 'playlist1' }))
  const tracks = ['a', 'a', 'b', 'c'].map((artistName, i) => ({
    artistName,
    id: String(i),
    title: 'title',
    durationSeconds: 90,
    genres: ['Pop'],
    favorite: i === 1,
  }))
  const action = playlistAction({ candidates: async () => tracks, save })
  const a = await createAgent({
    storage: false,
    actions: [action],
    provider: {
      async *stream() {
        yield {
          type: 'action',
          name: 'create_playlist',
          params: { name: 'Night', count: 3, maxPerArtist: 1, exclude: ['c'], genres: ['pop'] },
        }
      },
    },
  })
  await a.send('夜晚开车听的歌单')
  const draft = a.getSnapshot().drafts[0]
  expect(save).not.toHaveBeenCalled()
  expect(draft.preview).toMatchObject({ seconds: 180, missing: 1 })
  await a.actions.confirm(draft.id, draft.version)
  expect(save).toHaveBeenCalledWith({
    name: 'Night',
    trackIds: ['1', '2'],
    idempotencyKey: draft.id + ':1',
  })
})
