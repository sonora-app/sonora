export type Track = {
  id: string
  title: string
  artist: string
  album: string
  duration: number
  addedAt: number
  blob: Blob
  mimeType: string
  hash?: string
  streamUrl?: string
}

export type Section = 'home' | 'library' | 'playlists' | 'explore' | 'podcasts' | 'settings'