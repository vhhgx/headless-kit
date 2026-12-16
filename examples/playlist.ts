import { defineAction } from '../packages/agent/index.js'
export interface Track {
  id: string
  title: string
  artistName: string
  durationSeconds: number
  genres: string[]
  favorite?: boolean
}
export interface PlaylistInput {
  name: string
  genres?: string[]
  artists?: string[]
  exclude?: string[]
  count: number
  maxPerArtist?: number
  scene?: string
  mood?: string
}
export interface PlaylistLibrary {
  // The host filters the query to tracks the logged-in user may access.
  candidates(criteria: PlaylistInput): Promise<Track[]>
  // Recheck access and commit the playlist and tracks atomically, keyed by the supplied id.
  save(input: { name: string; trackIds: string[]; idempotencyKey: string }): Promise<{ id: string }>
}
export interface Preview {
  name: string
  tracks: Track[]
  seconds: number
  missing: number
}
const strings = {
  type: 'array',
  items: { type: 'string', minLength: 1, maxLength: 80 },
  maxItems: 12,
} as const
const normalize = (text: string) => text.trim().toLowerCase()
export function playlistAction(library: PlaylistLibrary) {
  return defineAction<PlaylistInput, Preview, { id: string }>({
    name: 'create_playlist',
    description:
      '从本地曲库创建或调整歌单。根据场景和心情推断适合的曲风，保留用户之前的要求。缺少曲目时不要虚构歌曲。',
    schema: {
      type: 'object',
      required: ['name', 'count'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 100 },
        count: { type: 'integer', minimum: 1, maximum: 100 },
        genres: strings,
        artists: strings,
        exclude: strings,
        scene: { type: 'string' },
        mood: { type: 'string' },
        maxPerArtist: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
    confirmation: 'required',
    async preview(input) {
      const tracks: Track[] = []
      const seen = new Set<string>()
      const artists = new Map<string, number>()
      const candidates = await library.candidates(input)
      const genres = input.genres?.map(normalize)
      const selectedArtists = input.artists?.map(normalize)
      for (const track of [...candidates].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))) {
        const artist = normalize(track.artistName)
        const count = artists.get(artist) ?? 0
        if (seen.has(track.id) || count >= (input.maxPerArtist ?? input.count)) continue
        if (genres?.length && !track.genres.some((g) => genres.includes(normalize(g)))) continue
        if (selectedArtists?.length && !selectedArtists.includes(artist)) continue
        const haystack = normalize([artist, track.title, ...track.genres].join(' '))
        if (input.exclude?.some((t) => haystack.includes(normalize(t)))) continue
        seen.add(track.id)
        artists.set(artist, count + 1)
        tracks.push(track)
        if (tracks.length === input.count) break
      }
      return {
        name: input.name,
        tracks,
        seconds: tracks.reduce((n, t) => n + t.durationSeconds, 0),
        missing: input.count - tracks.length,
      }
    },
    execute(input, preview, ctx) {
      if (!preview.tracks.length) throw Error('没有匹配的歌曲')
      return library.save({
        name: input.name,
        trackIds: preview.tracks.map((t) => t.id),
        idempotencyKey: ctx.idempotencyKey,
      })
    },
  })
}
