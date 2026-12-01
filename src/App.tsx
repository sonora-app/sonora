import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Album, ArrowDownToLine, AudioLines, Check, ChevronDown,
  Disc3, FolderPlus, Heart, Home, ListMusic, MoreHorizontal, Music2, Pause, Music,
  Play, Plus, Search, Settings, SkipBack, SkipForward, SlidersHorizontal,
  Upload, Volume2, X, Repeat, Shuffle, ChevronUp, Podcast, ArrowLeft,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { formatTime, getTracks, removeTrack, saveTracks } from './library'
import type { Section, Track } from './types'

type NavItem = { id: Section; label: string; icon: LucideIcon }

const navigation: NavItem[] = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'library', label: 'Mi biblioteca', icon: Album },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'explore', label: 'Explorar', icon: Search },
]
const coverColors = ['cover-violet', 'cover-blue', 'cover-orange', 'cover-green', 'cover-pink']

type PodcastShow = {
  collectionId: number
  collectionName: string
  artistName: string
  artworkUrl600?: string
  artworkUrl100?: string
  collectionViewUrl?: string
  trackCount?: number
}
type MusicResult = {
  trackId: number
  trackName: string
  artistName: string
  collectionName?: string
  artworkUrl100?: string
  artworkUrl60?: string
  previewUrl?: string
  trackTimeMillis?: number
}
type YouTubeResult = {
  id: { videoId: string }
  snippet: { title: string; channelTitle: string; thumbnails?: { medium?: { url: string }; default?: { url: string } } }
}

type YouTubePlayer = {
  playVideo: () => void; pauseVideo: () => void; seekTo: (seconds: number, allowSeekAhead: boolean) => void
  setVolume: (volume: number) => void; getCurrentTime: () => number; getDuration: () => number
  getPlayerState: () => number; destroy: () => void
}
type YouTubeApi = {
  Player: new (element: HTMLElement, options: {
    videoId: string; playerVars?: Record<string, number | string>
    events: { onReady: (event: { target: YouTubePlayer }) => void; onStateChange: (event: { target: YouTubePlayer; data: number }) => void; onError: () => void }
  }) => YouTubePlayer
}
type YouTubeWindow = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void }
let youtubeApiPromise: Promise<YouTubeApi> | null = null
function loadYouTubeApi(): Promise<YouTubeApi> {
  const host = window as YouTubeWindow
  if (host.YT?.Player) return Promise.resolve(host.YT)
  if (youtubeApiPromise) return youtubeApiPromise
  youtubeApiPromise = new Promise<YouTubeApi>((resolve, reject) => {
    const previousReady = host.onYouTubeIframeAPIReady
    host.onYouTubeIframeAPIReady = () => {
      previousReady?.()
      if (host.YT?.Player) resolve(host.YT)
      else reject(new Error('YouTube Player API no disponible'))
    }
    let script = document.getElementById('youtube-iframe-api') as HTMLScriptElement | null
    if (!script) {
      script = document.createElement('script')
      script.id = 'youtube-iframe-api'
      script.src = 'https://www.youtube.com/iframe_api'
      script.onerror = () => reject(new Error('No se pudo cargar YouTube'))
      document.head.appendChild(script)
    }
  }).catch(error => { youtubeApiPromise = null; throw error })
  return youtubeApiPromise!
}

type PodcastEpisode = {
  trackId: number
  trackName: string
  episodeUrl?: string
  releaseDate?: string
  trackTimeMillis?: number
  description?: string
  wrapperType: string
}

async function fingerprint(file: Blob): Promise<string> {
  const buffer = await file.arrayBuffer()
  if (globalThis.crypto?.subtle?.digest) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    } catch {
      // Continue with the local fallback on browsers where Web Crypto is restricted.
    }
  }
  const bytes = new Uint8Array(buffer)
  let first = 0x811c9dc5
  let second = 0x9e3779b9
  for (let index = 0; index < bytes.length; index++) {
    first = Math.imul(first ^ bytes[index], 0x01000193)
    second = Math.imul(second ^ (bytes[index] + index), 0x85ebca6b)
  }
  return `local-${bytes.length}-${(first >>> 0).toString(16)}-${(second >>> 0).toString(16)}`
}

function createTrackId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `track-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function readMetadata(file: File): Promise<{ title: string; artist: string; album: string; duration: number }> {
  return new Promise(resolve => {
    const audio = new Audio()
    const url = URL.createObjectURL(file)
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => {
      const name = file.name.replace(/\.[^.]+$/, '')
      const parts = name.split(' - ')
      URL.revokeObjectURL(url)
      resolve({ title: parts.length > 1 ? parts.slice(1).join(' - ') : name, artist: parts.length > 1 ? parts[0] : 'Artista desconocido', album: 'Archivos locales', duration: Number.isFinite(audio.duration) ? audio.duration : 0 })
    }
    audio.onerror = () => {
      URL.revokeObjectURL(url)
      resolve({ title: file.name.replace(/\.[^.]+$/, ''), artist: 'Artista desconocido', album: 'Archivos locales', duration: 0 })
    }
    audio.src = url
  })
}

export default function App() {
  const [section, setSection] = useState<Section>('home')
  const [tracks, setTracks] = useState<Track[]>([])
  const [current, setCurrent] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false)
  const [query, setQuery] = useState('')
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(0.8)
  const [liked, setLiked] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('sonora-liked-tracks') || '[]') as string[] } catch { return [] } })
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)
  const [fileDragActive, setFileDragActive] = useState(false)
  const fileDragDepthRef = useRef(0)
  const [shuffle, setShuffle] = useState(false)
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off')
  const [playerOpen, setPlayerOpen] = useState(false)
  const [youtubeDisplayMode, setYoutubeDisplayMode] = useState<'cover' | 'video'>('cover')
  const [queueOpen, setQueueOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [exploreTab, setExploreTab] = useState<'for-you' | 'music' | 'podcasts'>('for-you')
  const [musicQuery, setMusicQuery] = useState('')
  const [musicResults, setMusicResults] = useState<MusicResult[]>([])
  const [musicLoading, setMusicLoading] = useState(false)
  const [musicError, setMusicError] = useState('')
  const [youtubeQuery, setYoutubeQuery] = useState('')
  const [youtubeSearchOpen, setYoutubeSearchOpen] = useState(false)
  const [youtubeResults, setYoutubeResults] = useState<YouTubeResult[]>([])
  const [youtubeLoading, setYoutubeLoading] = useState(false)
  const [youtubeError, setYoutubeError] = useState('')
  const [selectedYoutube, setSelectedYoutube] = useState<YouTubeResult | null>(null)
  const [youtubeTargetTrackId, setYoutubeTargetTrackId] = useState<string | null>(null)
  const [spotifyMatchQueue, setSpotifyMatchQueue] = useState<Track[]>([])
  const [spotifyMatchIndex, setSpotifyMatchIndex] = useState(0)
  const [spotifyMatchCandidate, setSpotifyMatchCandidate] = useState<YouTubeResult | null>(null)
  const [spotifyMatchLoading, setSpotifyMatchLoading] = useState(false)
  const [spotifyMatchPaused, setSpotifyMatchPaused] = useState(false)
  const [spotifyMatchMessage, setSpotifyMatchMessage] = useState('')
  const [spotifyManualMode, setSpotifyManualMode] = useState(false)
  const [spotifyQueuePickerOpen, setSpotifyQueuePickerOpen] = useState(false)
  const [podcastQuery, setPodcastQuery] = useState('')
  const [podcastResults, setPodcastResults] = useState<PodcastShow[]>([])
  const [selectedPodcast, setSelectedPodcast] = useState<PodcastShow | null>(null)
  const [podcastEpisodes, setPodcastEpisodes] = useState<PodcastEpisode[]>([])
  const [podcastLoading, setPodcastLoading] = useState(false)
  const [episodesLoading, setEpisodesLoading] = useState(false)
  const [podcastError, setPodcastError] = useState('')
  const audioRef = useRef<HTMLAudioElement>(null)
  const streamAudioRef = useRef<HTMLAudioElement>(null)
  const youtubeMountRef = useRef<HTMLDivElement>(null)
  const youtubePlayerRef = useRef<YouTubePlayer | null>(null)
  const repeatModeRef = useRef(repeatMode)
  const nextTrackRef = useRef<(direction: number) => void>(() => {})
  const [miniPosition, setMiniPosition] = useState<{ x: number; y: number } | null>(null)
  const dragOffsetRef = useRef<{ x: number; y: number } | null>(null)
  const dragPointerIdRef = useRef<number | null>(null)
  const artworkLookupRef = useRef(new Set<string>())
  const [failedArtworkIds, setFailedArtworkIds] = useState<string[]>([])
  const seekWasPlayingRef = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const spotifyFileRef = useRef<HTMLInputElement>(null)
  const objectUrl = useRef<string | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const gainNodeRef = useRef<GainNode | null>(null)
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null)

  const prepareAudioOutput = () => {
    const audio = audioRef.current
    if (!audio) return
    audio.crossOrigin = 'anonymous'
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return
    try {
      if (!audioContextRef.current) audioContextRef.current = new AudioContextClass()
      const context = audioContextRef.current
      if (!sourceNodeRef.current) {
        const source = context.createMediaElementSource(audio)
        const gain = context.createGain()
        source.connect(gain)
        gain.connect(context.destination)
        sourceNodeRef.current = source
        gainNodeRef.current = gain
        audio.volume = 1
      }
      if (gainNodeRef.current) gainNodeRef.current.gain.setTargetAtTime(volume, context.currentTime, 0.015)
      if (context.state === 'suspended') void context.resume()
    } catch {
      // Keep native playback available if Web Audio is unavailable.
    }
  }

  const changeVolume = (nextVolume: number) => {
    setVolume(nextVolume)
    if (gainNodeRef.current && audioContextRef.current) {
      gainNodeRef.current.gain.setTargetAtTime(nextVolume, audioContextRef.current.currentTime, 0.015)
    } else if (audioRef.current) {
      audioRef.current.volume = nextVolume
    }
    if (streamAudioRef.current) streamAudioRef.current.volume = nextVolume
    if (current?.youtubeVideoId) youtubePlayerRef.current?.setVolume(Math.round(nextVolume * 100))
  }

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (dragPointerIdRef.current !== event.pointerId || !dragOffsetRef.current) return
      setMiniPosition({
        x: Math.max(8, Math.min(window.innerWidth - 208, event.clientX - dragOffsetRef.current.x)),
        y: Math.max(8, Math.min(window.innerHeight - 237, event.clientY - dragOffsetRef.current.y)),
      })
    }
    const stop = (event: PointerEvent) => {
      if (dragPointerIdRef.current !== event.pointerId) return
      dragPointerIdRef.current = null
      dragOffsetRef.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  useEffect(() => {
    getTracks().then(items => {
      setTracks(items)
      try {
        const saved = localStorage.getItem('sonora-spotify-match-queue')
        if (saved) {
          const parsed = JSON.parse(saved) as { ids?: string[]; index?: number; paused?: boolean }
          const pending = (parsed.ids ?? []).map(id => items.find(track => track.id === id)).filter((track): track is Track => Boolean(track))
          if (pending.length) { setSpotifyMatchQueue(pending); setSpotifyMatchIndex(Math.min(parsed.index ?? 0, pending.length - 1)); setSpotifyMatchPaused(parsed.paused ?? true) }
          else localStorage.removeItem('sonora-spotify-match-queue')
        }
      } catch { localStorage.removeItem('sonora-spotify-match-queue') }
    }).catch(() => setNotice('No se pudo abrir la biblioteca local.'))
    // Ask browsers that support it to protect the local music database from automatic eviction.
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist().catch(() => false)
    }
  }, [])
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !current || current.streamUrl || current.youtubeVideoId) return
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = URL.createObjectURL(current.blob)
    audio.src = objectUrl.current
    audio.volume = gainNodeRef.current ? 1 : volume
    if (playing) audio.play().catch(() => setPlaying(false))
  }, [current])
  useEffect(() => {
    if (gainNodeRef.current && audioContextRef.current) gainNodeRef.current.gain.setTargetAtTime(volume, audioContextRef.current.currentTime, 0.015)
    else if (audioRef.current) audioRef.current.volume = volume
    if (streamAudioRef.current) streamAudioRef.current.volume = volume
  }, [volume])
  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current) }, [])
  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 6500)
    return () => window.clearTimeout(timeout)
  }, [notice])
  const filtered = useMemo(() => tracks.filter(track => `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(query.toLowerCase())), [tracks, query])
  useEffect(() => { try { localStorage.setItem('sonora-liked-tracks', JSON.stringify(liked)) } catch { /* Favorites remain available for this session if storage is unavailable. */ } }, [liked])
  useEffect(() => {
    if (!spotifyMatchQueue.length || spotifyMatchPaused || spotifyManualMode || spotifyMatchCandidate || spotifyMatchLoading || spotifyMatchMessage || spotifyMatchIndex >= spotifyMatchQueue.length) return
    const track = spotifyMatchQueue[spotifyMatchIndex], today = new Date().toISOString().slice(0, 10)
    let used = 0
    try { const saved = JSON.parse(localStorage.getItem('sonora-youtube-daily-searches') || '{}') as { date?: string; count?: number }; used = saved.date === today ? (saved.count ?? 0) : 0 } catch { used = 0 }
    if (used >= 70) { setSpotifyMatchMessage('Has llegado al límite diario de SONORA para buscar vídeos. Tu progreso está guardado; podrás continuar mañana.'); return }
    setSpotifyMatchLoading(true)
    const apiKey = import.meta.env.VITE_YOUTUBE_API_KEY
    if (!apiKey) { setSpotifyMatchLoading(false); setSpotifyMatchMessage('Falta configurar la clave de YouTube.'); return }
    try { localStorage.setItem('sonora-youtube-daily-searches', JSON.stringify({ date: today, count: used + 1 })) } catch { /* Daily quota guard is best-effort. */ }
    const params = new URLSearchParams({ part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '5', q: `${track.title} ${track.artist} official audio`, key: apiKey })
    let cancelled = false
    fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`)
      .then(async response => { const data = await response.json() as { items?: YouTubeResult[]; error?: { message?: string } }; if (!response.ok) throw new Error(data.error?.message || 'No se pudo consultar YouTube.'); return (data.items ?? []).filter(item => item.id?.videoId) })
      .then(results => { if (!cancelled) { setSpotifyMatchCandidate(results[0] ?? null); if (!results.length) setSpotifyMatchMessage('No apareció una coincidencia clara. Puedes buscarla manualmente o saltarla.') } })
      .catch(error => { if (!cancelled) setSpotifyMatchMessage(error instanceof Error && error.message.toLowerCase().includes('quota') ? 'YouTube ha agotado su cuota diaria. Tu progreso queda guardado.' : 'No se pudo buscar esta canción. Puedes reintentar o continuar manualmente.') })
      .finally(() => { if (!cancelled) setSpotifyMatchLoading(false) })
    return () => { cancelled = true }
  }, [spotifyMatchQueue, spotifyMatchIndex, spotifyMatchCandidate, spotifyMatchMessage, spotifyMatchPaused, spotifyManualMode])
  useEffect(() => {
    if (!spotifyMatchQueue.length) return
    try { localStorage.setItem('sonora-spotify-match-queue', JSON.stringify({ ids: spotifyMatchQueue.map(track => track.id), index: spotifyMatchIndex, paused: spotifyMatchPaused })) } catch { /* Queue persistence is best-effort. */ }
  }, [spotifyMatchQueue, spotifyMatchIndex, spotifyMatchPaused])
  const advanceSpotifyMatch = () => {
    setSpotifyMatchCandidate(null); setSpotifyMatchMessage(''); setSpotifyManualMode(false); setYoutubeTargetTrackId(null)
    if (spotifyMatchIndex + 1 >= spotifyMatchQueue.length) {
      try { localStorage.removeItem('sonora-spotify-match-queue') } catch { /* ignore */ }
      setSpotifyMatchQueue([]); setSpotifyMatchIndex(0)
    } else setSpotifyMatchIndex(index => index + 1)
  }
  const confirmSpotifyMatch = async () => {
    const track = spotifyMatchQueue[spotifyMatchIndex], video = spotifyMatchCandidate
    if (!track || !video) return
    const updated: Track = { ...track, streamUrl: undefined, catalogOnly: false, youtubeVideoId: video.id.videoId, youtubeTitle: video.snippet.title, youtubeChannel: video.snippet.channelTitle, youtubeThumbnail: video.snippet.thumbnails?.medium?.url || video.snippet.thumbnails?.default?.url }
    try { await saveTracks([updated]); setTracks(items => items.map(item => item.id === updated.id ? updated : item)); advanceSpotifyMatch() }
    catch { setSpotifyMatchMessage('No se pudo guardar esta vinculación. Puedes reintentar.') }
  }
  const openSpotifyQueuePicker = () => setSpotifyQueuePickerOpen(true)
  const chooseSpotifyQueueTrack = (track: Track, index: number) => {
    setSpotifyMatchIndex(index)
    setSpotifyMatchCandidate(null)
    setSpotifyMatchMessage('')
    setSpotifyManualMode(true)
    setSpotifyQueuePickerOpen(false)
    setYoutubeTargetTrackId(track.id)
    setYoutubeQuery(`${track.title} ${track.artist}`)
    setYoutubeResults([])
    setYoutubeError('')
    setYoutubeSearchOpen(true)
    setSection('explore')
    setExploreTab('music')
    void searchYouTube(`${track.title} ${track.artist}`)
  }
  const searchPodcasts = async () => {
    const term = podcastQuery.trim()
    if (!term) return
    setPodcastLoading(true)
    setPodcastError('')
    setSelectedPodcast(null)
    setPodcastEpisodes([])
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=ES&media=podcast&entity=podcast&explicit=No&limit=24`
      const response = await fetch(url)
      if (!response.ok) throw new Error('No se pudo consultar el catálogo.')
      const data = await response.json() as { results?: PodcastShow[] }
      setPodcastResults(data.results ?? [])
      if (!(data.results?.length)) setPodcastError('No se encontraron podcasts. Prueba con otra búsqueda.')
    } catch {
      setPodcastError('No se pudo cargar el catálogo. Comprueba tu conexión e inténtalo de nuevo.')
    } finally {
      setPodcastLoading(false)
    }
  }
  const openPodcast = async (podcast: PodcastShow) => {
    setSelectedPodcast(podcast)
    setPodcastEpisodes([])
    setEpisodesLoading(true)
    setPodcastError('')
    try {
      const url = `https://itunes.apple.com/lookup?id=${podcast.collectionId}&country=ES&media=podcast&entity=podcastEpisode&limit=40`
      const response = await fetch(url)
      if (!response.ok) throw new Error('No se pudieron cargar los episodios.')
      const data = await response.json() as { results?: PodcastEpisode[] }
      const episodes = (data.results ?? []).filter(item => item.wrapperType === 'podcastEpisode' && item.episodeUrl)
      setPodcastEpisodes(episodes)
      if (!episodes.length) setPodcastError('Este podcast no ofrece episodios reproducibles desde SONORA.')
    } catch {
      setPodcastError('No se pudieron cargar los episodios. Prueba más tarde.')
    } finally {
      setEpisodesLoading(false)
    }
  }
  const playPodcastEpisode = (episode: PodcastEpisode) => {
    const audio = streamAudioRef.current
    if (!audio || !episode.episodeUrl || !selectedPodcast) return
    audioRef.current?.pause()
    audio.pause()
    audio.removeAttribute('crossorigin')
    audio.src = episode.episodeUrl
    audio.volume = volume
    const seconds = (episode.trackTimeMillis ?? 0) / 1000
    setCurrent({
      id: `podcast-${episode.trackId}`,
      title: episode.trackName,
      artist: selectedPodcast.collectionName,
      album: 'Podcast',
      duration: seconds,
      addedAt: Date.now(),
      blob: new Blob(),
      mimeType: 'audio/mpeg',
      streamUrl: episode.episodeUrl,
    })
    setProgress(0)
    setDuration(seconds)
    setNotice('')
    audio.play().then(() => setPlaying(true)).catch(() => {
      setPlaying(false)
      setNotice('No se pudo reproducir este episodio. Prueba otro.')
    })
  }
  const chooseYoutubeVideo = async (video: YouTubeResult) => {
    setYoutubeDisplayMode('cover')
    setSelectedYoutube(video)
    const targetId = youtubeTargetTrackId
    if (!targetId) {
      audioRef.current?.pause(); streamAudioRef.current?.pause()
      setCurrent({ id: `youtube-${video.id.videoId}`, title: video.snippet.title, artist: video.snippet.channelTitle, album: 'YouTube', duration: 0, addedAt: Date.now(), blob: new Blob(), mimeType: 'video/youtube', youtubeVideoId: video.id.videoId, youtubeTitle: video.snippet.title, youtubeChannel: video.snippet.channelTitle, youtubeThumbnail: video.snippet.thumbnails?.medium?.url || video.snippet.thumbnails?.default?.url })
      setProgress(0); setDuration(0); setPlaying(true); setPlayerOpen(false)
      return
    }
    const original = tracks.find(track => track.id === targetId)
    if (!original) return
    const updated: Track = {
      ...original, streamUrl: undefined, catalogOnly: false,
      youtubeVideoId: video.id.videoId, youtubeTitle: video.snippet.title,
      youtubeChannel: video.snippet.channelTitle,
      youtubeThumbnail: video.snippet.thumbnails?.medium?.url || video.snippet.thumbnails?.default?.url,
    }
    try {
      await saveTracks([updated])
      setTracks(items => items.map(track => track.id === targetId ? updated : track))
      audioRef.current?.pause()
      streamAudioRef.current?.pause()
      setCurrent(updated)
      setProgress(0); setDuration(0); setPlaying(false)
      setSection('explore'); setExploreTab('music')
      setNotice('Canción vinculada a YouTube y guardada en tu biblioteca.')
      setYoutubeTargetTrackId(null)
      if (spotifyMatchQueue[spotifyMatchIndex]?.id === targetId) advanceSpotifyMatch()
      setPlaying(true)
      setPlayerOpen(false)
    } catch {
      setNotice('No se pudo guardar la elección. Tu canción original sigue en la biblioteca.')
    }
  }
  const searchYouTube = async (overrideQuery?: string) => {
    const term = (overrideQuery ?? youtubeQuery).trim()
    if (!term) return
    const apiKey = import.meta.env.VITE_YOUTUBE_API_KEY
    if (!apiKey) {
      setYoutubeError('Falta configurar la clave de YouTube. Revisa el secreto de GitHub.')
      return
    }
    setYoutubeQuery(term)
    setYoutubeLoading(true)
    setYoutubeError('')
    setSelectedYoutube(null)
    try {
      const params = new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoEmbeddable: 'true',
        maxResults: '10',
        q: term,
        key: apiKey,
      })
      const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`)
      const data = await response.json() as { items?: YouTubeResult[]; error?: { message?: string } }
      if (!response.ok) throw new Error(data.error?.message || 'No se pudo consultar YouTube.')
      const results = (data.items ?? []).filter(item => item.id?.videoId)
      setYoutubeResults(results)
      if (!results.length) setYoutubeError('No se encontraron vídeos que se puedan reproducir aquí.')
    } catch (error) {
      setYoutubeError(error instanceof Error && error.message.includes('quota')
        ? 'Se alcanzó la cuota diaria de búsquedas de YouTube. Prueba mañana.'
        : 'No se pudo buscar en YouTube. Comprueba la conexión y las restricciones de la clave.')
    } finally {
      setYoutubeLoading(false)
    }
  }
  const searchYoutubeTrack = (track: Track) => {
    setYoutubeSearchOpen(true)
    if (track.youtubeVideoId) {
      setCurrent(track)
      setSelectedYoutube({ id: { videoId: track.youtubeVideoId }, snippet: { title: track.youtubeTitle || track.title, channelTitle: track.youtubeChannel || track.artist, thumbnails: track.youtubeThumbnail ? { medium: { url: track.youtubeThumbnail } } : undefined } })
      setPlaying(true); setPlayerOpen(false); return
    }
    setYoutubeTargetTrackId(track.id)
    const term = `${track.title} ${track.artist}`
    setSection('explore'); setExploreTab('music')
    void searchYouTube(term)
  }
  const searchMusic = async () => {
    const term = musicQuery.trim()
    if (!term) return
    setMusicLoading(true)
    setMusicError('')
    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=ES&media=music&entity=song&explicit=No&limit=30`
      const response = await fetch(url)
      if (!response.ok) throw new Error('No se pudo consultar el catálogo.')
      const data = await response.json() as { results?: MusicResult[] }
      const results = (data.results ?? []).filter(item => item.previewUrl)
      setMusicResults(results)
      if (!results.length) setMusicError('No se encontraron canciones con vista previa. Prueba otra búsqueda.')
    } catch {
      setMusicError('No se pudo cargar el catálogo. Comprueba tu conexión e inténtalo de nuevo.')
    } finally { setMusicLoading(false) }
  }
  const playMusicPreview = (song: MusicResult) => {
    const audio = streamAudioRef.current
    if (!audio || !song.previewUrl) return
    audioRef.current?.pause()
    audio.pause()
    audio.removeAttribute('crossorigin')
    audio.src = song.previewUrl
    audio.volume = volume
    setCurrent({ id: `preview-${song.trackId}`, title: song.trackName, artist: song.artistName, album: song.collectionName || 'Vista previa', duration: 30, addedAt: Date.now(), blob: new Blob(), mimeType: 'audio/mpeg', streamUrl: song.previewUrl })
    setProgress(0)
    setDuration(30)
    setNotice('Vista previa de 30 segundos. Para escuchar la canción completa, usa una fuente autorizada.')
    audio.play().then(() => setPlaying(true)).catch(() => { setPlaying(false); setNotice('No se pudo reproducir esta vista previa.') })
  }
  const playTrack = (track: Track) => {
    setYoutubeDisplayMode('cover')
    if (current?.id === track.id) { togglePlayback(); return }
    if (track.youtubeVideoId) {
      audioRef.current?.pause(); streamAudioRef.current?.pause()
      setCurrent(track)
      setSelectedYoutube({ id: { videoId: track.youtubeVideoId }, snippet: { title: track.youtubeTitle || track.title, channelTitle: track.youtubeChannel || track.artist, thumbnails: track.youtubeThumbnail ? { medium: { url: track.youtubeThumbnail } } : undefined } })
      setProgress(0); setDuration(0); setPlaying(true); setPlayerOpen(false); return
    }
    if (track.catalogOnly && !track.streamUrl) {
      setNotice('Esta canción está en tu lista de Spotify, pero no tiene vista previa disponible. Puedes buscarla en Explorar.')
      window.setTimeout(() => setNotice(''), 6500)
      return
    }
    audioRef.current?.pause()
    if (track.streamUrl) {
      const audio = streamAudioRef.current
      if (!audio) return
      audio.pause()
      audio.removeAttribute('crossorigin')
      audio.src = track.streamUrl
      audio.volume = volume
      setCurrent(track)
      setProgress(0)
      setDuration(track.duration || 30)
      audio.play().then(() => setPlaying(true)).catch(() => { setPlaying(false); setNotice('No se pudo reproducir la vista previa.') })
      return
    }
    streamAudioRef.current?.pause()
    if (streamAudioRef.current) { streamAudioRef.current.removeAttribute('src'); streamAudioRef.current.load() }
    prepareAudioOutput()
    setCurrent(track)
    setPlaying(true)
    setProgress(0)
  }
  const togglePlayback = () => {
    if (!current) {
      if (tracks[0]) playTrack(tracks[0])
      else fileRef.current?.click()
      return
    }
    if (current.youtubeVideoId) {
      const nextPlaying = !playing
      nextPlaying ? youtubePlayerRef.current?.playVideo() : youtubePlayerRef.current?.pauseVideo()
      setPlaying(nextPlaying)
      return
    }
    const audio = current.streamUrl ? streamAudioRef.current : audioRef.current
    if (!audio) return
    if (audio.paused) {
      if (!current.streamUrl) prepareAudioOutput()
      audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
    } else {
      audio.pause()
      setPlaying(false)
    }
  }
  const nextTrack = (direction: number) => {
    if (current?.streamUrl && current.id.startsWith('podcast-')) {
      const index = podcastEpisodes.findIndex(episode => `podcast-${episode.trackId}` === current.id)
      const next = index + direction
      if (next >= 0 && next < podcastEpisodes.length) playPodcastEpisode(podcastEpisodes[next])
      return
    }
    if (current?.youtubeVideoId) { const index = tracks.findIndex(track => track.id === current.id); const next = index + direction; if (next >= 0 && next < tracks.length) playTrack(tracks[next]); return }
    if (current?.streamUrl && current.id.startsWith('preview-')) {
      const index = musicResults.findIndex(song => `preview-${song.trackId}` === current.id)
      const next = index + direction
      if (next >= 0 && next < musicResults.length) playMusicPreview(musicResults[next])
      return
    }
    if (!tracks.length) return
    if (tracks.length === 1 && repeatMode === 'all' && direction > 0) {
      if (audioRef.current) {
        audioRef.current.currentTime = 0
        audioRef.current.play().catch(() => setPlaying(false))
      }
      return
    }
    const index = tracks.findIndex(track => track.id === current?.id)
    if (direction > 0 && shuffle && tracks.length > 1) {
      let next = index
      while (next === index) next = Math.floor(Math.random() * tracks.length)
      playTrack(tracks[next])
      return
    }
    if (direction > 0 && repeatMode !== 'all' && index === tracks.length - 1) {
      setPlaying(false)
      if (audioRef.current) audioRef.current.currentTime = 0
      return
    }
    const next = (index + direction + tracks.length) % tracks.length
    playTrack(tracks[next])
  }
  const handleEnded = () => {
    const audio = current?.streamUrl ? streamAudioRef.current : audioRef.current
    if (current?.id.startsWith('preview-')) { setPlaying(false); return }
    if (repeatMode === 'one' && audio) {
      audio.currentTime = 0
      audio.play().catch(() => setPlaying(false))
      return
    }
    nextTrack(1)
  }

  repeatModeRef.current = repeatMode
  nextTrackRef.current = nextTrack

  useEffect(() => {
    const videoId = current?.youtubeVideoId
    if (!videoId || !youtubeMountRef.current) return
    let cancelled = false
    let player: YouTubePlayer | null = null
    loadYouTubeApi().then(api => {
      if (cancelled || !youtubeMountRef.current) return
      player = new api.Player(youtubeMountRef.current, {
        videoId,
        playerVars: { playsinline: 1, controls: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: event => {
            if (cancelled) { event.target.destroy(); return }
            youtubePlayerRef.current = event.target
            event.target.setVolume(Math.round(volume * 100))
            const total = event.target.getDuration()
            if (total > 0) setDuration(total)
            if (playing) event.target.playVideo()
          },
          onStateChange: event => {
            if (cancelled) return
            setPlaying(event.data === 1 || event.data === 3)
            const total = event.target.getDuration()
            if (total > 0) setDuration(total)
            if (event.data === 0) {
              if (repeatModeRef.current === 'one') {
                event.target.seekTo(0, true)
                event.target.playVideo()
              } else nextTrackRef.current(1)
            }
          },
          onError: () => {
            if (!cancelled) { setPlaying(false); setNotice('Este vídeo no se puede reproducir dentro de SONORA. Prueba otro resultado.') }
          },
        },
      })
      youtubePlayerRef.current = player
    }).catch(() => {
      if (!cancelled) setNotice('No se pudo iniciar el reproductor oficial de YouTube.')
    })
    return () => {
      cancelled = true
      if (youtubePlayerRef.current === player) youtubePlayerRef.current = null
      player?.destroy()
    }
  }, [current?.youtubeVideoId])

  useEffect(() => {
    if (!current?.youtubeVideoId) return
    const timer = window.setInterval(() => {
      const player = youtubePlayerRef.current
      if (!player) return
      const time = player.getCurrentTime()
      const total = player.getDuration()
      if (Number.isFinite(time)) setProgress(time)
      if (Number.isFinite(total) && total > 0) setDuration(total)
      const state = player.getPlayerState()
      setPlaying(state === 1 || state === 3)
    }, 250)
    return () => window.clearInterval(timer)
  }, [current?.youtubeVideoId])

  const beginSeek = () => {
    seekWasPlayingRef.current = playing
    if (!playing) return
    if (current?.youtubeVideoId) youtubePlayerRef.current?.pauseVideo()
    else (current?.streamUrl ? streamAudioRef.current : audioRef.current)?.pause()
    setPlaying(false)
  }
  const endSeek = () => {
    if (!seekWasPlayingRef.current) return
    seekWasPlayingRef.current = false
    if (current?.youtubeVideoId) youtubePlayerRef.current?.playVideo()
    else {
      const audio = current?.streamUrl ? streamAudioRef.current : audioRef.current
      void audio?.play().catch(() => setPlaying(false))
    }
    setPlaying(true)
  }

  const startMiniDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (playerOpen && youtubeDisplayMode === 'video') return
    event.preventDefault()
    const rect = event.currentTarget.parentElement?.getBoundingClientRect()
    if (!rect) return
    dragPointerIdRef.current = event.pointerId
    dragOffsetRef.current = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* Window listeners remain as fallback. */ }
    setMiniPosition({ x: rect.left, y: rect.top })
  }

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setImporting(true)
    try {
      const accepted = Array.from(files).filter(file => file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(file.name))
      const knownHashes = new Set<string>()
      for (const track of tracks) {
        const hash = track.hash || await fingerprint(track.blob)
        knownHashes.add(hash)
        if (!track.hash) track.hash = hash
      }
      const additions: Track[] = []
      let duplicates = 0
      for (const file of accepted) {
        const hash = await fingerprint(file)
        if (knownHashes.has(hash)) { duplicates++; continue }
        knownHashes.add(hash)
        const metadata = await readMetadata(file)
        additions.push({ id: createTrackId(), ...metadata, addedAt: Date.now(), blob: file, mimeType: file.type || 'audio/mpeg', hash })
      }
      try {
        if (additions.length) await saveTracks(additions)
        if (tracks.some(track => track.hash)) await saveTracks(tracks)
      } catch {
        setNotice('No se pudo guardar. Puede que el almacenamiento del navegador esté lleno.')
        return
      }
      const updated = [...additions, ...tracks]
      setTracks(updated)
      if (!accepted.length) setNotice('No se encontraron archivos de audio compatibles.')
      else if (additions.length && duplicates) setNotice(`${additions.length} añadidas · ${duplicates} duplicadas omitidas`)
      else if (additions.length) setNotice(`${additions.length} ${additions.length === 1 ? 'canción añadida' : 'canciones añadidas'} a tu biblioteca`)
      else setNotice('Esa música ya está en tu biblioteca. No se añadieron duplicados.')
    } catch {
      setNotice('No se pudo preparar el archivo de audio. Prueba con otro formato.')
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
      window.setTimeout(() => setNotice(''), 6500)
    }
  }
  const importSpotifyCsv = async (file: File | null) => {
    if (!file) return
    setImporting(true)
    try {
      const text = await file.text()
      const parseRow = (line: string) => {
        const cells: string[] = []
        let value = '', quoted = false
        for (let i = 0; i < line.length; i++) {
          const char = line[i]
          if (char === '"' && quoted && line[i + 1] === '"') { value += '"'; i++ }
          else if (char === '"') quoted = !quoted
          else if (char === ',' && !quoted) { cells.push(value); value = '' }
          else value += char
        }
        cells.push(value)
        return cells
      }
      const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim())
      if (lines.length < 2) throw new Error('CSV vacío')
      const headers = parseRow(lines[0])
      const column = (name: string) => headers.indexOf(name)
      const get = (cells: string[], name: string) => { const i = column(name); return i >= 0 ? (cells[i] || '').trim() : '' }
      const existing = new Set(tracks.map(track => track.id))
      const additions: Track[] = []
      let duplicates = 0
      for (const line of lines.slice(1)) {
        const cells = parseRow(line)
        const uri = get(cells, 'URI de la canción')
        const title = get(cells, 'Nombre de la canción')
        if (!uri || !title) continue
        const id = `spotify-${uri.split(':').pop()}`
        if (existing.has(id)) { duplicates++; continue }
        existing.add(id)
        const artist = get(cells, 'Nombre(s) del artista') || 'Artista desconocido'
        const album = get(cells, 'Nombre del álbum') || 'Spotify'
        const duration = Number(get(cells, 'Duración de la canción (ms)')) / 1000
        const addedAt = Date.parse(get(cells, 'Añadido en')) || Date.now()
        const preview = get(cells, 'URL de vista previa de la canción')
        additions.push({
          id, title, artist, album, duration: Number.isFinite(duration) ? duration : 0,
          addedAt, blob: new Blob(), mimeType: 'audio/mpeg',
          ...(preview ? { streamUrl: preview } : {}),
          ...(get(cells, 'URL de la imagen del álbum') ? { artworkUrl: get(cells, 'URL de la imagen del álbum') } : {}),
          catalogOnly: true,
        })
      }
      if (!additions.length) {
        setNotice(duplicates ? 'Estas canciones ya estaban importadas.' : 'No se encontraron canciones válidas en el CSV.')
      } else {
        await saveTracks(additions)
        setTracks(currentTracks => [...additions, ...currentTracks])
        setNotice(`${additions.length} canciones importadas${duplicates ? ` · ${duplicates} duplicadas omitidas` : ''}. Buscando coincidencias de YouTube una por una.`)
        setSpotifyMatchQueue(additions); setSpotifyMatchIndex(0); setSpotifyMatchCandidate(null); setSpotifyMatchMessage(''); setSpotifyMatchPaused(false)
      }
    } catch {
      setNotice('No se pudo leer el CSV. Usa el archivo CSV original exportado desde Spotify.')
    } finally {
      setImporting(false)
      if (spotifyFileRef.current) spotifyFileRef.current.value = ''
      window.setTimeout(() => setNotice(''), 6500)
    }
  }
  const deleteTrack = async (track: Track) => {
    await removeTrack(track.id)
    setTracks(items => items.filter(item => item.id !== track.id))
    setSelectedTrackIds(items => items.filter(id => id !== track.id))
    if (current?.id === track.id) { audioRef.current?.pause(); streamAudioRef.current?.pause(); setCurrent(null); setPlaying(false) }
  }
  const toggleLike = (id: string) => setLiked(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])
  const toggleTrackSelection = (id: string) => setSelectedTrackIds(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])
  const selectAllTracks = () => setSelectedTrackIds(items => items.length === tracks.length ? [] : tracks.map(track => track.id))
  const addSelectedToFavorites = () => {
    setLiked(items => [...new Set([...items, ...selectedTrackIds])])
    setNotice(`${selectedTrackIds.length} ${selectedTrackIds.length === 1 ? 'canción añadida' : 'canciones añadidas'} a Favoritos.`)
    setSelectionMode(false); setSelectedTrackIds([])
  }
  const deleteSelectedTracks = async () => {
    const ids = [...selectedTrackIds]
    try {
      for (const id of ids) await removeTrack(id)
      setTracks(items => items.filter(track => !ids.includes(track.id)))
      setLiked(items => items.filter(id => !ids.includes(id)))
      if (current && ids.includes(current.id)) { audioRef.current?.pause(); streamAudioRef.current?.pause(); setCurrent(null); setPlaying(false) }
      setNotice(`${ids.length} ${ids.length === 1 ? 'canción eliminada' : 'canciones eliminadas'} de tu biblioteca.`)
      setSelectionMode(false); setSelectedTrackIds([])
    } catch {
      setNotice('No se pudieron eliminar todas las canciones. Inténtalo de nuevo.')
    }
  }
  const handleArtworkError = async (track: Track) => {
    if (artworkLookupRef.current.has(track.id)) {
      setFailedArtworkIds(items => items.includes(track.id) ? items : [...items, track.id])
      return
    }
    artworkLookupRef.current.add(track.id)
    try {
      const term = encodeURIComponent(`${track.title} ${track.artist}`)
      const response = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=8&country=ES`)
      if (!response.ok) throw new Error('Artwork lookup failed')
      const data = await response.json() as { results?: MusicResult[] }
      const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
      const wantedTitle = normalize(track.title)
      const wantedArtists = track.artist.split(',').map(normalize).filter(Boolean)
      const match = (data.results ?? []).find(result => {
        const titleMatch = normalize(result.trackName) === wantedTitle
        const artist = normalize(result.artistName)
        const artistMatch = wantedArtists.some(name => artist.includes(name) || name.includes(artist))
        return titleMatch && artistMatch
      })
      const artwork = match?.artworkUrl100
      if (!artwork) { setFailedArtworkIds(items => items.includes(track.id) ? items : [...items, track.id]); return }
      const updated = { ...track, artworkUrl: artwork.replace(/100x100bb\./, '600x600bb.') }
      await saveTracks([updated])
      setTracks(items => items.map(item => item.id === track.id ? updated : item))
      setCurrent(item => item?.id === track.id ? updated : item)
    } catch {
      setFailedArtworkIds(items => items.includes(track.id) ? items : [...items, track.id])
    }
  }
  const title = navigation.find(item => item.id === section)?.label ?? 'Ajustes'

  return (
    <div className="app-shell"
      onDragEnter={event => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        fileDragDepthRef.current += 1
        setFileDragActive(true)
      }}
      onDragOver={event => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={event => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1)
        if (fileDragDepthRef.current === 0) setFileDragActive(false)
      }}
      onDrop={event => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        fileDragDepthRef.current = 0
        setFileDragActive(false)
        const dropped = Array.from(event.dataTransfer.files)
        const csvFiles = dropped.filter(file => file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv')
        const audioFiles = dropped.filter(file => file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|aac|ogg|opus)$/i.test(file.name))
        if (csvFiles.length) {
          void (async () => {
            for (const csv of csvFiles) await importSpotifyCsv(csv)
            if (audioFiles.length) await importFiles(audioFiles as unknown as FileList)
          })()
        } else {
          void importFiles(event.dataTransfer.files)
        }
      }}>
      <aside className="sidebar">
        <button className="brand" onClick={() => setSection('home')} aria-label="SONORA, inicio">
          <span className="brand-mark"><img src="/sonora-s.svg?v=0.8.17" alt="" /></span>
          <span>SONORA<span className="brand-dot">.</span></span>
        </button>
        <div className="side-label">MENÚ</div>
        <nav className="nav-list">
          {navigation.map(item => {
            const Icon = item.icon
            return <button key={item.id} className={`nav-item ${section === item.id ? 'active' : ''}`} onClick={() => setSection(item.id)}><Icon size={18} /><span>{item.label}</span></button>
          })}
          <button className={`nav-item mobile-settings ${section === 'settings' ? 'active' : ''}`} onClick={() => setSection('settings')}><Settings size={18}/><span>Ajustes</span></button>
        </nav>
        <div className="side-divider" />
        <div className="side-label">TU ESPACIO</div>
        <button className={`nav-item ${section === 'settings' ? 'active' : ''}`} onClick={() => setSection('settings')}><Settings size={18}/><span>Ajustes</span></button>
        <div className="sidebar-bottom">
          <div className="offline-card"><span className="online-indicator"/><div><strong>Tu música, siempre</strong><small>Biblioteca guardada en este dispositivo</small></div></div>
          <div className="profile-row"><div className="profile-avatar"><img src="/sonora-s.svg?v=0.7.0" alt="" /></div><div><strong>Tu espacio</strong><small>Biblioteca personal</small></div><MoreHorizontal size={18}/></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>SONORA</span><span className="crumb-slash">/</span><strong>{title}</strong></div>
          <div className="top-actions">
            <label className={`search-box ${searchOpen ? 'search-open' : ''}`}><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar en tu música..." /><kbd>⌘ K</kbd></label>
            <button className="mobile-search-button" aria-label="Buscar música" onClick={() => setSearchOpen(value => !value)}><Search size={18}/></button>
            <button className="icon-button" aria-label="Ajustes" onClick={() => setSection('settings')}><SlidersHorizontal size={18}/></button>
            <button className="import-button" onClick={() => fileRef.current?.click()}><Plus size={17}/> <span>Importar música</span></button>
          </div>
        </header>

        <div className="content">
          {section === 'home' && <>
            <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line"/> TU MÚSICA, A TU MANERA</div><h1>El sonido de<br/><span>tu mundo.</span></h1><p>Todo lo que escuchas, en un solo lugar.</p></div><div className="hero-art" aria-hidden="true"><div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/><div className="hero-disc"><div className="disc-center"><AudioLines size={34}/></div></div><div className="floating-note note-one">♪</div><div className="floating-note note-two">♫</div></div></section>
            <section className="quick-actions"><button className="quick-card import-card" onClick={() => fileRef.current?.click()}><span className="quick-icon"><Upload size={19}/></span><span><strong>Importa tu música</strong><small>Añade archivos desde tu dispositivo</small></span><Plus size={18} className="quick-arrow"/></button><button className="quick-card library-card" onClick={() => setSection('library')}><span className="quick-icon"><Disc3 size={19}/></span><span><strong>Tu biblioteca</strong><small>Tu colección personal</small></span><ChevronDown size={18} className="quick-arrow rotate-arrow"/></button></section>
            <section className="section-block"><div className="section-heading"><div><span className="eyebrow">TU COLECCIÓN</span><h2>{query ? 'Resultados de búsqueda' : 'Escuchado recientemente'}</h2></div><button className="text-button" onClick={() => setSection('library')}>Ver biblioteca <span>↗</span></button></div>
              {filtered.length ? <TrackList tracks={filtered.slice(0,5)} current={current} playing={playing} liked={liked} onPlay={playTrack} onLike={toggleLike} onDelete={deleteTrack} onYoutubeSearch={searchYoutubeTrack} onArtworkError={handleArtworkError} failedArtworkIds={failedArtworkIds}/> : query ? <div className="no-results">No hay resultados para esta búsqueda.</div> : <EmptyState onImport={() => fileRef.current?.click()}/>}
            </section>
            <section className="bottom-note"><div className="note-icon"><ArrowDownToLine size={18}/></div><div><strong>Tu música también puede estar sin conexión.</strong><p>Los archivos que importes se guardan en este dispositivo, no se suben a ningún servidor.</p></div><span className="note-tag">PRIVADO</span></section>
          </>}

          {section === 'library' && <section className="section-block page-section"><div className="page-title-row"><div><span className="eyebrow">TU COLECCIÓN PERSONAL</span><h1>Mi biblioteca<span className="title-count">{tracks.length}</span></h1><p>Tus archivos de música, reunidos en un solo lugar.</p></div><div className="library-import-actions"><button className="secondary-button" onClick={() => { setSelectionMode(value => !value); setSelectedTrackIds([]) }}>{selectionMode ? 'Cancelar' : 'Seleccionar'}</button><button className="secondary-button" onClick={() => spotifyFileRef.current?.click()}><Upload size={16}/> Importar Spotify</button><button className="primary-button" onClick={() => fileRef.current?.click()}><Plus size={17}/> Añadir canciones</button></div></div>{selectionMode && tracks.length > 0 && <div className="bulk-selection-bar"><span>{selectedTrackIds.length} seleccionadas</span><div><button className="bulk-action-button" onClick={selectAllTracks}>{selectedTrackIds.length === tracks.length ? 'Quitar selección' : 'Seleccionar todo'}</button><button className="bulk-action-button" disabled={!selectedTrackIds.length} onClick={addSelectedToFavorites}><Heart size={15}/> Favoritos</button><button className="bulk-action-button bulk-delete-button" disabled={!selectedTrackIds.length} onClick={() => void deleteSelectedTracks()}>Eliminar</button></div></div>}{tracks.length ? <TrackList tracks={filtered} current={current} playing={playing} liked={liked} onPlay={playTrack} onLike={toggleLike} onDelete={deleteTrack} onYoutubeSearch={searchYoutubeTrack} onArtworkError={handleArtworkError} failedArtworkIds={failedArtworkIds} selectionMode={selectionMode} selectedTrackIds={selectedTrackIds} onSelect={toggleTrackSelection}/> : <EmptyState onImport={() => fileRef.current?.click()}/>}</section>}

          {section === 'playlists' && <section className="section-block page-section"><div className="page-title-row"><div><span className="eyebrow">ORDENA TU SONIDO</span><h1>Playlists</h1><p>Tus canciones, agrupadas a tu manera.</p></div></div><div className="feature-empty"><div className="feature-empty-icon"><ListMusic size={28}/></div><h3>Tu próxima banda sonora empieza aquí.</h3><p>La creación y edición de playlists llegará en la siguiente actualización.</p><span className="coming-label">EN DESARROLLO · 0.5.0</span></div></section>}

          {section === 'explore' && <section className="section-block page-section explore-page">
            <div className="page-title-row"><div><span className="eyebrow">TU PRÓXIMO DESCUBRIMIENTO</span><h1>Explorar</h1><p>Música y podcasts elegidos para descubrir algo nuevo.</p></div></div>
            <div className="explore-tabs" role="tablist" aria-label="Explorar contenido">
              <button className={exploreTab === 'for-you' ? 'active' : ''} onClick={() => setExploreTab('for-you')}>Para ti</button>
              <button className={exploreTab === 'music' ? 'active' : ''} onClick={() => setExploreTab('music')}>Canciones</button>
              <button className={exploreTab === 'podcasts' ? 'active' : ''} onClick={() => setExploreTab('podcasts')}>Podcasts</button>
            </div>
            {exploreTab === 'for-you' && <div className="discovery-home">
              <article className="discovery-feature">
                <span className="eyebrow">SONORA TE INVITA A DESCUBRIR</span>
                <h2>Amor a primer escucha.</h2>
                <p>Encuentra canciones nuevas, prueba sus vistas previas y guarda las que te gusten.</p>
                <button className="primary-button" onClick={() => { setExploreTab('music'); setYoutubeSearchOpen(false); setYoutubeQuery(''); setYoutubeResults([]); setYoutubeTargetTrackId(null) }}><Music size={16}/> Descubrir canciones</button>
              </article>
              <div className="discovery-shortcuts">
                <button className="discovery-shortcut" onClick={() => setExploreTab('music')}><span className="discovery-shortcut-icon"><Music size={20}/></span><span><strong>Descubrir música</strong><small>Busca canciones, artistas y álbumes</small></span><span className="discovery-chevron">›</span></button>
                <button className="discovery-shortcut" onClick={() => setExploreTab('podcasts')}><span className="discovery-shortcut-icon"><Podcast size={20}/></span><span><strong>Explorar podcasts</strong><small>Encuentra nuevas voces y episodios</small></span><span className="discovery-chevron">›</span></button>
              </div>
              <div className="apple-music-panel">
                <div><span className="eyebrow">INTEGRACIÓN MUSICAL</span><h3>Apple Music en SONORA</h3><p>Estamos preparando la conexión para explorar el catálogo y reproducir canciones completas con una cuenta autorizada.</p></div>
                <span className="apple-music-status">Próximamente</span>
              </div>
              <p className="catalog-note">Las recomendaciones personalizadas se irán formando a partir de tus escuchas y favoritos. Tu biblioteca local seguirá guardada en este dispositivo.</p>
            </div>}
            {exploreTab === 'music' && <div className="explore-content">
              <button className="youtube-manual-open" onClick={() => { if (youtubeSearchOpen && spotifyManualMode) setSpotifyManualMode(false); setYoutubeSearchOpen(value => !value) }}><Search size={16}/>{youtubeSearchOpen ? 'Cerrar búsqueda de YouTube' : 'Buscar o vincular una canción en YouTube'}</button>
              {youtubeSearchOpen && <section className="youtube-discovery">
                <div className="youtube-heading"><div><span className="eyebrow">REPRODUCCIÓN COMPLETA</span><h2>Buscar en YouTube</h2><p>Elige el vídeo correcto una sola vez y quedará vinculado a tu biblioteca.</p></div><span className="youtube-brand">YouTube</span></div>
                <form className="podcast-search" onSubmit={event => { event.preventDefault(); void searchYouTube() }}>
                  <Search size={19}/><input value={youtubeQuery} onChange={event => setYoutubeQuery(event.target.value)} placeholder="Canción o artista..." aria-label="Buscar en YouTube"/>
                  <button type="submit" disabled={youtubeLoading || !youtubeQuery.trim()}>{youtubeLoading ? 'Buscando…' : 'Buscar'}</button>
                </form>
                {youtubeError && <p className="podcast-error">{youtubeError}</p>}
                                {youtubeResults.length > 0 && <div className="youtube-results">{youtubeResults.map(video => <button className={selectedYoutube?.id.videoId === video.id.videoId ? 'youtube-result active' : 'youtube-result'} key={video.id.videoId} onClick={() => void chooseYoutubeVideo(video)}>
                  <img src={video.snippet.thumbnails?.medium?.url || video.snippet.thumbnails?.default?.url || ''} alt="" loading="lazy"/><span><strong>{video.snippet.title}</strong><small>{video.snippet.channelTitle}</small></span><Play size={17} fill="currentColor"/>
                </button>)}</div>}
                <p className="catalog-note">El vídeo se reproduce directamente desde YouTube, con sus controles y anuncios cuando correspondan. Google aplica una cuota diaria de búsquedas.</p>
                {spotifyManualMode && <button className="spotify-match-later" onClick={advanceSpotifyMatch}>Saltar esta canción y continuar con la siguiente</button>}
              </section>}
              <form className="podcast-search" onSubmit={event => { event.preventDefault(); void searchMusic() }}>
                <Search size={19}/><input value={musicQuery} onChange={event => setMusicQuery(event.target.value)} placeholder="¿Qué quieres escuchar?" aria-label="Buscar canciones"/>
                <button type="submit" disabled={musicLoading || !musicQuery.trim()}>{musicLoading ? 'Buscando…' : 'Buscar'}</button>
              </form>
              {musicError && <p className="podcast-error">{musicError}</p>}
              {musicResults.length > 0 && <div className="music-results">{musicResults.map(song => <article className="music-result" key={song.trackId}>
                <img src={song.artworkUrl100 || song.artworkUrl60 || ''} alt="" loading="lazy"/>
                <div className="music-result-copy"><strong>{song.trackName}</strong><small>{song.artistName}</small><em>{song.collectionName || 'Sencillo'} · Vista previa</em></div>
                <button className="podcast-episode-play" onClick={() => playMusicPreview(song)} aria-label={`Escuchar vista previa de ${song.trackName}`}><Play size={17} fill="currentColor"/></button>
              </article>)}</div>}
              {!musicResults.length && !musicLoading && !musicError && <div className="podcast-empty-large"><Music size={32}/><h3>Encuentra tu próxima canción</h3><p>Busca por título, artista o álbum. Podrás escuchar una vista previa.</p></div>}
              <p className="catalog-note">Las canciones vinculadas a YouTube se reproducen con su vídeo y controles oficiales.</p>
            </div>}
            {exploreTab === 'podcasts' && <div className="explore-content">
              <form className="podcast-search" onSubmit={event => { event.preventDefault(); void searchPodcasts() }}>
                <Search size={19}/><input value={podcastQuery} onChange={event => setPodcastQuery(event.target.value)} placeholder="Busca por tema o nombre..." aria-label="Buscar podcasts"/>
                <button type="submit" disabled={podcastLoading || !podcastQuery.trim()}>{podcastLoading ? 'Buscando…' : 'Buscar'}</button>
              </form>
              {selectedPodcast ? <div className="podcast-detail">
                <button className="podcast-back" onClick={() => { setSelectedPodcast(null); setPodcastEpisodes([]); setPodcastError('') }}><ArrowLeft size={16}/> Volver a resultados</button>
                <div className="podcast-show-heading"><img src={selectedPodcast.artworkUrl600 || selectedPodcast.artworkUrl100 || ''} alt=""/><div><span className="eyebrow">PODCAST</span><h2>{selectedPodcast.collectionName}</h2><p>{selectedPodcast.artistName}</p><small>{selectedPodcast.trackCount ? `${selectedPodcast.trackCount} episodios publicados` : 'Episodios disponibles'}</small></div></div>
                <div className="podcast-episode-heading"><h3>Episodios recientes</h3><span>{podcastEpisodes.length ? `${podcastEpisodes.length} disponibles` : ''}</span></div>
                {episodesLoading ? <div className="podcast-empty"><span className="podcast-loader"/>Cargando episodios…</div> : podcastEpisodes.length ? <div className="podcast-episode-list">{podcastEpisodes.map(episode => <article className="podcast-episode" key={episode.trackId}>
                  <div className="podcast-episode-icon"><Podcast size={19}/></div><div className="podcast-episode-info"><strong>{episode.trackName}</strong><p>{(episode.description || 'Episodio del podcast').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 170)}</p><small>{episode.releaseDate ? new Date(episode.releaseDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Fecha no disponible'}{episode.trackTimeMillis ? ` · ${formatTime(episode.trackTimeMillis / 1000)}` : ''}</small></div>
                  <button className="podcast-episode-play" onClick={() => playPodcastEpisode(episode)} aria-label={`Reproducir ${episode.trackName}`}><Play size={17} fill="currentColor"/></button>
                </article>)}</div> : !podcastError && <div className="podcast-empty">No hay episodios para mostrar.</div>}
                {podcastError && <p className="podcast-error">{podcastError}</p>}
              </div> : <>
                <div className="podcast-discovery"><div className="podcast-discovery-icon"><Podcast size={22}/></div><div><strong>Tu próximo podcast está aquí</strong><p>Busca temas que te interesen y explora los últimos episodios.</p></div></div>
                {podcastError && <p className="podcast-error">{podcastError}</p>}
                {podcastResults.length > 0 && <div className="podcast-grid">{podcastResults.map(podcast => <button className="podcast-card" key={podcast.collectionId} onClick={() => void openPodcast(podcast)}>
                  <img src={podcast.artworkUrl600 || podcast.artworkUrl100 || ''} alt="" loading="lazy"/><span className="podcast-card-copy"><strong>{podcast.collectionName}</strong><small>{podcast.artistName}</small><em>{podcast.trackCount ? `${podcast.trackCount} episodios` : 'Ver episodios'}</em></span>
                </button>)}</div>}
                {!podcastResults.length && !podcastLoading && <div className="podcast-empty-large"><Podcast size={32}/><h3>Busca algo que te interese</h3><p>Historia, tecnología, humor, ciencia, actualidad y mucho más.</p></div>}
              </>}
            </div>}
          </section>}
          {section === 'settings' && <section className="section-block page-section"><div className="page-title-row"><div><span className="eyebrow">TU EXPERIENCIA</span><h1>Ajustes</h1><p>Controla cómo funciona SONORA en este dispositivo.</p></div></div><div className="settings-panel"><div className="setting-row"><div><strong>Almacenamiento local</strong><p>Tu biblioteca se guarda en este navegador mediante IndexedDB.</p></div><span className="setting-status"><Check size={14}/> Activo</span></div><div className="setting-row"><div><strong>Versión de SONORA</strong><p>Versión 0.8.18 · biblioteca, búsqueda musical, podcasts y YouTube.</p></div><span className="version-pill">0.8.18</span></div><div className="setting-row"><div><strong>Conexiones externas</strong><p>YouTube para vídeos musicales e iTunes para búsqueda y podcasts.</p></div><span className="setting-status">Conectados</span></div></div></section>}
        </div>
      </main>

      <footer className="player-bar">
        <div className="now-playing"><button className="now-playing-open" onClick={() => setPlayerOpen(true)} aria-label="Abrir reproductor"><span className={`mini-cover ${current ? coverColors[Math.max(0, tracks.findIndex(t => t.id === current.id)) % coverColors.length] : 'empty-cover'}`}>{current?.artworkUrl && !failedArtworkIds.includes(current.id) ? <img src={current.artworkUrl} alt="" onError={() => handleArtworkError(current)}/> : current ? <Music2 size={19}/> : <AudioLines size={19}/>}</span><span className="track-meta"><strong>{current?.title ?? 'Nada sonando todavía'}</strong><small>{current?.artist ?? 'Elige una canción de tu biblioteca'}</small></span><ChevronUp className="expand-player-icon" size={15}/></button>{current && <button className={`like-button ${liked.includes(current.id) ? 'liked' : ''}`} onClick={() => toggleLike(current.id)} aria-label="Me gusta"><Heart size={17} fill={liked.includes(current.id) ? 'currentColor' : 'none'}/></button>}</div>
        <div className="player-controls"><div className="control-buttons"><button className={`player-icon mode-button ${shuffle ? 'mode-active' : ''}`} aria-label={shuffle ? 'Desactivar aleatorio' : 'Activar aleatorio'} title="Aleatorio" onClick={() => setShuffle(value => !value)}><Shuffle size={16}/></button><button className="player-icon" aria-label="Anterior" onClick={() => nextTrack(-1)}><SkipBack size={17} fill="currentColor"/></button><button className="play-button" aria-label={playing ? 'Pausar' : 'Reproducir'} onClick={togglePlayback}>{playing ? <Pause size={17} fill="currentColor"/> : <Play size={17} fill="currentColor"/>}</button><button className="player-icon" aria-label="Siguiente" onClick={() => nextTrack(1)}><SkipForward size={17} fill="currentColor"/></button><button className={`player-icon mode-button ${repeatMode !== 'off' ? 'mode-active' : ''}`} aria-label={repeatMode === 'off' ? 'Activar repetir lista' : repeatMode === 'all' ? 'Repetir una canción' : 'Desactivar repetición'} title={repeatMode === 'off' ? 'Repetir: desactivado' : repeatMode === 'all' ? 'Repetir lista' : 'Repetir una canción'} onClick={() => setRepeatMode(mode => mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off')}><Repeat size={16}/>{repeatMode === 'one' && <span className="repeat-one">1</span>}</button></div><div className="timeline"><span>{formatTime(progress)}</span><input aria-label="Progreso" type="range" min="0" max={Math.max(duration, 1)} value={Math.min(progress, Math.max(duration, 1))} disabled={duration <= 0} onPointerDown={beginSeek} onPointerUp={endSeek} onPointerCancel={endSeek} onChange={event => { const value = Number(event.target.value); setProgress(value); if (current?.youtubeVideoId) youtubePlayerRef.current?.seekTo(value, true); else { const audio = current?.streamUrl ? streamAudioRef.current : audioRef.current; if (audio) audio.currentTime = value } }}/><span>{formatTime(duration)}</span></div></div>
        <div className="player-extra"><Volume2 size={18}/><input aria-label="Volumen" type="range" min="0" max="1" step="0.01" value={volume} onChange={event => changeVolume(Number(event.target.value))}/><button className="queue-button" aria-label="Abrir biblioteca" onClick={() => setSection('library')}><ListMusic size={19}/></button></div>
      </footer>
      {playerOpen && <div className={`full-player ${current?.youtubeVideoId && youtubeDisplayMode === 'video' ? 'youtube-video-open' : ''}`} role={current?.youtubeVideoId && youtubeDisplayMode === 'video' ? undefined : 'dialog'} aria-modal={current?.youtubeVideoId && youtubeDisplayMode === 'video' ? undefined : true} aria-label="Reproductor de SONORA">
        <div className="full-player-top"><button className="full-player-close" onClick={() => setPlayerOpen(false)} aria-label="Cerrar reproductor"><X size={21}/></button><span>{current?.id.startsWith('podcast-') ? 'PODCAST' : current?.id.startsWith('preview-') ? 'VISTA PREVIA' : 'REPRODUCIENDO DESDE TU BIBLIOTECA'}</span><button className="full-player-queue" onClick={() => setQueueOpen(value => !value)} aria-label="Mostrar lista"><ListMusic size={20}/></button></div>
        <div className="full-player-content">
          {current?.youtubeVideoId ? <><div className="youtube-mode-switch"><button className={youtubeDisplayMode === 'cover' ? 'active' : ''} onClick={() => setYoutubeDisplayMode('cover')}>Portada</button><button className={youtubeDisplayMode === 'video' ? 'active' : ''} onClick={() => { setMiniPosition(null); setYoutubeDisplayMode('video'); setPlayerOpen(true); setQueueOpen(false) }}>Videoclip</button></div>{youtubeDisplayMode === 'cover' && <div className="full-cover youtube-artwork">{current.artworkUrl || current.youtubeThumbnail ? <img src={current.artworkUrl || current.youtubeThumbnail} alt={`Portada de ${current.title}`} onError={() => handleArtworkError(current)}/> : <Music2 size={68}/>}</div>}</> : <div className={`full-cover ${current ? coverColors[Math.max(0, tracks.findIndex(t => t.id === current.id)) % coverColors.length] : 'empty-cover'}`}>{current ? <Music2 size={68}/> : <AudioLines size={68}/>}</div>}
          <div className="full-track-info"><div><strong>{current?.title ?? 'Nada sonando todavía'}</strong><small>{current?.artist ?? 'Elige una canción de tu biblioteca'}</small></div>{current && <button className={`like-button ${liked.includes(current.id) ? 'liked' : ''}`} onClick={() => toggleLike(current.id)} aria-label="Me gusta"><Heart size={22} fill={liked.includes(current.id) ? 'currentColor' : 'none'}/></button>}</div>
          <div className="full-timeline"><input aria-label="Progreso del audio" type="range" min="0" max={Math.max(duration, 1)} value={Math.min(progress, Math.max(duration, 1))} disabled={duration <= 0} onPointerDown={beginSeek} onPointerUp={endSeek} onPointerCancel={endSeek} onChange={event => { const value = Number(event.target.value); setProgress(value); if (current?.youtubeVideoId) youtubePlayerRef.current?.seekTo(value, true); else { const audio = current?.streamUrl ? streamAudioRef.current : audioRef.current; if (audio) audio.currentTime = value } }}/><div><span>{formatTime(progress)}</span><span>{formatTime(duration)}</span></div></div>
          <div className="full-controls"><button className={`player-icon mode-button ${shuffle ? 'mode-active' : ''}`} aria-label="Aleatorio" onClick={() => setShuffle(value => !value)}><Shuffle size={20}/></button><button className="player-icon" aria-label="Anterior" onClick={() => nextTrack(-1)}><SkipBack size={23} fill="currentColor"/></button><button className="full-play-button" aria-label={playing ? 'Pausar' : 'Reproducir'} onClick={togglePlayback}>{playing ? <Pause size={27} fill="currentColor"/> : <Play size={27} fill="currentColor"/>}</button><button className="player-icon" aria-label="Siguiente" onClick={() => nextTrack(1)}><SkipForward size={23} fill="currentColor"/></button><button className={`player-icon mode-button ${repeatMode !== 'off' ? 'mode-active' : ''}`} aria-label="Cambiar repetición" onClick={() => setRepeatMode(mode => mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off')}><Repeat size={20}/>{repeatMode === 'one' && <span className="repeat-one">1</span>}</button></div>
          <div className="full-player-tools"><div className="full-volume-control"><Volume2 size={18}/><input aria-label="Volumen del reproductor" type="range" min="0" max="1" step="0.01" value={volume} onChange={event => changeVolume(Number(event.target.value))}/><span>{Math.round(volume * 100)}%</span></div><button className={`full-list-toggle ${queueOpen ? 'active' : ''}`} onClick={() => setQueueOpen(value => !value)}><ListMusic size={17}/>{queueOpen ? 'Ocultar lista' : 'Ver lista'} <span>{tracks.length}</span></button></div>
          <div className="full-player-bottom"><span>{shuffle ? 'Aleatorio activado' : 'Orden de biblioteca'}</span><span>{repeatMode === 'off' ? 'Sin repetición' : repeatMode === 'all' ? 'Repetir biblioteca' : 'Repetir canción'}</span></div>
          {queueOpen && <div className="full-queue-list"><h3>Tu lista de reproducción</h3>{tracks.length ? tracks.map((track, index) => <button key={track.id} className={`full-queue-track ${current?.id === track.id ? 'active' : ''}`} onClick={() => { playTrack(track); setQueueOpen(false) }}><span className="full-queue-index">{index + 1}</span><span className="full-queue-meta"><strong>{track.title}</strong><small>{track.artist}</small></span><Play size={15}/></button>) : <p>Añade canciones a tu biblioteca para verlas aquí.</p>}</div>}
        </div>
      </div>}
      {current?.youtubeVideoId && <div className={`youtube-player-frame youtube-floating-frame ${playerOpen && youtubeDisplayMode === 'video' ? 'expanded' : ''}`} style={miniPosition ? { left: miniPosition.x, top: miniPosition.y, right: 'auto', bottom: 'auto', transform: 'none' } : undefined}>
        <div className="youtube-drag-handle" onPointerDown={startMiniDrag} onDoubleClick={() => setPlayerOpen(true)} title="Arrastra para mover · doble clic para abrir">
          <span>SONORA</span><button onPointerDown={event => event.stopPropagation()} onClick={() => setPlayerOpen(true)} aria-label="Abrir reproductor"><ChevronUp size={14}/></button>
        </div><div ref={youtubeMountRef} className="youtube-api-mount" />
      </div>}
      <audio ref={audioRef} preload="none" onTimeUpdate={event => setProgress(event.currentTarget.currentTime)} onLoadedMetadata={event => setDuration(event.currentTarget.duration || 0)} onEnded={handleEnded} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => { if (!current?.streamUrl) setPlaying(false) }}/>
      <audio ref={streamAudioRef} preload="none" onTimeUpdate={event => setProgress(event.currentTarget.currentTime)} onLoadedMetadata={event => setDuration(event.currentTarget.duration || current?.duration || 0)} onEnded={handleEnded} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => { setPlaying(false); setNotice('No se pudo reproducir este episodio. Prueba otro o inténtalo más tarde.') }}/>
      <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus" multiple hidden onChange={event => importFiles(event.target.files)}/>
      <input ref={spotifyFileRef} type="file" accept=".csv,text/csv" hidden onChange={event => importSpotifyCsv(event.target.files?.[0] ?? null)}/>
      {spotifyQueuePickerOpen && spotifyMatchQueue.length > 0 && <div className="spotify-match-overlay"><section className="spotify-match-card spotify-queue-picker"><div className="spotify-match-kicker">TU ARCHIVO IMPORTADO · {spotifyMatchQueue.length} CANCIONES</div><h2>Elige una canción</h2><p>Selecciona una canción de la lista para buscar su vídeo en YouTube.</p><div className="spotify-queue-picker-list">{spotifyMatchQueue.map((track, index) => <button key={track.id} className={`spotify-queue-picker-item ${index === spotifyMatchIndex ? 'active' : ''}`} onClick={() => chooseSpotifyQueueTrack(track, index)}><span className="spotify-queue-picker-number">{String(index + 1).padStart(2, '0')}</span><span className="spotify-queue-picker-copy"><strong>{track.title}</strong><small>{track.artist}</small></span><Search size={16}/></button>)}</div><button className="spotify-match-later" onClick={() => setSpotifyQueuePickerOpen(false)}>Volver</button></section></div>}
       {spotifyMatchQueue.length > 0 && spotifyMatchIndex < spotifyMatchQueue.length && !spotifyManualMode && !spotifyMatchPaused && !spotifyQueuePickerOpen && <div className="spotify-match-overlay"><section className="spotify-match-card"><div className="spotify-match-kicker">VINCULACIÓN DE YOUTUBE · {spotifyMatchIndex + 1} DE {spotifyMatchQueue.length}</div><h2>{spotifyMatchQueue[spotifyMatchIndex].title}</h2><p>{spotifyMatchQueue[spotifyMatchIndex].artist}</p>{spotifyMatchLoading ? <div className="spotify-match-status"><span className="import-spinner"/>Buscando una coincidencia reproducible…</div> : spotifyMatchCandidate ? <><div className="spotify-match-result"><div className="spotify-match-thumb">{(spotifyMatchCandidate.snippet.thumbnails?.medium?.url || spotifyMatchCandidate.snippet.thumbnails?.default?.url) ? <img src={spotifyMatchCandidate.snippet.thumbnails?.medium?.url || spotifyMatchCandidate.snippet.thumbnails?.default?.url} alt="" onError={event => { event.currentTarget.style.display = 'none' }}/> : <Play size={22}/>}</div><div><strong>{spotifyMatchCandidate.snippet.title}</strong><small>{spotifyMatchCandidate.snippet.channelTitle}</small></div></div><p className="spotify-match-question">¿Es la canción correcta?</p><div className="spotify-match-actions"><button className="spotify-match-search-button" onClick={openSpotifyQueuePicker}><ListMusic size={15}/> Ver lista y elegir</button><button className="primary-button" onClick={() => void confirmSpotifyMatch()}>Sí, vincular</button></div><button className="spotify-match-later" onClick={advanceSpotifyMatch}>Saltar esta canción</button></> : <><p className="spotify-match-message">{spotifyMatchMessage || 'Preparando la siguiente canción…'}</p><div className="spotify-match-actions"><button className="secondary-button" onClick={openSpotifyQueuePicker}>Ver lista y elegir</button><button className="primary-button" onClick={advanceSpotifyMatch}>Saltar canción</button></div>{spotifyMatchMessage.includes('límite diario') || spotifyMatchMessage.includes('agotado su cuota') ? <button className="spotify-match-later" onClick={() => { setSpotifyMatchLoading(false); setSpotifyMatchPaused(true) }}>Dejar para más tarde</button> : <button className="spotify-match-later" onClick={() => { setSpotifyMatchMessage(''); setSpotifyMatchCandidate(null) }}>Reintentar</button>}</>}<button className="spotify-match-later" onClick={() => { setSpotifyMatchLoading(false); setSpotifyMatchPaused(true) }}>Hacerlo más tarde · guardar progreso</button></section></div>}
      {spotifyMatchQueue.length > 0 && spotifyMatchPaused && <div className="spotify-match-resume"><span>Te quedan {spotifyMatchQueue.length - spotifyMatchIndex} canciones por vincular</span><button className="primary-button" onClick={() => { setSpotifyMatchPaused(false); if (spotifyMatchMessage.includes('límite diario') || spotifyMatchMessage.includes('agotado su cuota')) setSpotifyMatchMessage(''); }}>Continuar cuando quieras</button><button className="spotify-match-dismiss" onClick={() => { setSpotifyMatchLoading(false); setSpotifyMatchPaused(true) }} aria-label="Cerrar">×</button></div>}
      {fileDragActive && <div className="file-drop-overlay" aria-live="polite">
        <div className="file-drop-card"><div className="file-drop-icon"><Upload size={30}/></div><strong>Suelta tus archivos aquí</strong><span>Audio: MP3 · WAV · FLAC · M4A · OGG · OPUS · También acepta CSV de Spotify (liked.csv)</span></div>
      </div>}
      {notice && <div className="toast"><Check size={16}/>{notice}<button onClick={() => setNotice('')} aria-label="Cerrar"><X size={15}/></button></div>}
      {importing && <div className="import-overlay"><div className="import-spinner"/><span>Preparando tu música…</span></div>}
    </div>
  )
}

function EmptyState({ onImport }: { onImport: () => void }) {
  return <div className="empty-state"><div className="empty-art"><Disc3 size={34}/><span>♪</span></div><h3>Tu música empieza aquí.</h3><p>Importa tus archivos de audio y construye una biblioteca que sea solo tuya.</p><button className="primary-button" onClick={onImport}><FolderPlus size={17}/> Importar archivos</button><small>MP3 · WAV · FLAC · M4A · OGG</small></div>
}

function TrackList({ tracks, current, playing, liked, onPlay, onLike, onDelete, onYoutubeSearch, onArtworkError, failedArtworkIds = [], selectionMode = false, selectedTrackIds = [], onSelect }: {
  tracks: Track[]; current: Track | null; playing: boolean; liked: string[]
  onPlay: (track: Track) => void; onLike: (id: string) => void; onDelete: (track: Track) => void
  onYoutubeSearch?: (track: Track) => void
  onArtworkError?: (track: Track) => void; failedArtworkIds?: string[]
  selectionMode?: boolean; selectedTrackIds?: string[]; onSelect?: (id: string) => void
}) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  if (!tracks.length) return <div className="no-results">No hay resultados para esta búsqueda.</div>
  return <div className="track-table"><div className="track-table-head"><span>#</span><span>TÍTULO</span><span>ÁLBUM</span><span>FECHA AÑADIDA</span><span> </span></div>{tracks.map((track, index) => {
    const active = current?.id === track.id
    return <div className={`track-row ${active ? 'is-active' : ''} ${selectedTrackIds.includes(track.id) ? 'is-selected' : ''}`} key={track.id}><span className="track-index">{selectionMode ? <button className={`track-select-toggle ${selectedTrackIds.includes(track.id) ? 'selected' : ''}`} onClick={() => onSelect?.(track.id)} aria-label={selectedTrackIds.includes(track.id) ? `Quitar ${track.title} de la selección` : `Seleccionar ${track.title}`}><Check size={14}/></button> : active && playing ? <AudioLines size={15}/> : String(index + 1).padStart(2,'0')}</span><button className="track-main" onClick={() => selectionMode ? onSelect?.(track.id) : onPlay(track)}><span className={`track-cover ${coverColors[index % coverColors.length]}`}>{!track.artworkUrl || failedArtworkIds.includes(track.id) ? (active && playing ? <AudioLines size={18}/> : <Music2 size={17}/>) : <><Music2 size={17}/><img src={track.artworkUrl} alt={`Portada de ${track.title}`} loading="lazy" onError={() => onArtworkError?.(track)}/></>}</span><span className="track-text"><strong>{track.title}</strong><small>{track.artist}</small></span></button><span className="track-album">{track.album}</span><span className="track-date">{new Date(track.addedAt).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span><span className="track-actions"><button className={`like-button ${liked.includes(track.id) ? 'liked' : ''}`} onClick={() => onLike(track.id)} aria-label="Me gusta"><Heart size={16} fill={liked.includes(track.id) ? 'currentColor' : 'none'}/></button><div className="track-menu-wrap"><button className="delete-track" onClick={() => setOpenMenuId(openMenuId === track.id ? null : track.id)} aria-label="Más opciones" aria-expanded={openMenuId === track.id}><MoreHorizontal size={18}/></button>{openMenuId === track.id && <div className="track-menu"><button onClick={() => { onPlay(track); setOpenMenuId(null) }}>Reproducir</button>{(track.catalogOnly || track.youtubeVideoId) && onYoutubeSearch && <button onClick={() => { onYoutubeSearch(track); setOpenMenuId(null) }}>{track.youtubeVideoId ? 'Ver vídeo de YouTube' : 'Buscar en YouTube'}</button>}<button onClick={() => { onLike(track.id); setOpenMenuId(null) }}>{liked.includes(track.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'}</button><button className="danger-action" onClick={() => { onDelete(track); setOpenMenuId(null) }}>Eliminar de biblioteca</button></div>}</div></span></div>
  })}</div>
}