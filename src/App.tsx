import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Album, ArrowDownToLine, AudioLines, Check, ChevronDown, Compass,
  Disc3, FolderPlus, Heart, Home, ListMusic, MoreHorizontal, Music2, Pause,
  Play, Plus, Search, Settings, SkipBack, SkipForward, SlidersHorizontal,
  Upload, Volume2, X, Repeat, Shuffle, ChevronUp, Radio,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { formatTime, getTracks, removeTrack, saveTracks } from './library'
import type { Section, Track } from './types'

type NavItem = { id: Section; label: string; icon: LucideIcon }

const navigation: NavItem[] = [
  { id: 'home', label: 'Inicio', icon: Home },
  { id: 'library', label: 'Mi biblioteca', icon: Album },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'explore', label: 'Explorar', icon: Compass },
]
const coverColors = ['cover-violet', 'cover-blue', 'cover-orange', 'cover-green', 'cover-pink']

const radioStations = [
  { id: 'groovesalad', name: 'Groove Salad', genre: 'Ambient · Downtempo', description: 'Ritmos suaves y electrónica relajada.', urls: ['https://ice5.somafm.com/groovesalad-128-mp3', 'https://ice4.somafm.com/groovesalad-128-mp3'], color: 'cover-violet' },
  { id: 'indiepop', name: 'Indie Pop Rocks!', genre: 'Indie · Alternativa', description: 'Guitarras, melodías y nuevos sonidos.', urls: ['https://ice5.somafm.com/indiepop-128-mp3', 'https://ice2.somafm.com/indiepop-128-mp3'], color: 'cover-blue' },
  { id: 'secretagent', name: 'Secret Agent', genre: 'Cine · Espionaje', description: 'Bandas sonoras y ambientes de película.', urls: ['https://ice5.somafm.com/secretagent-128-mp3', 'https://ice2.somafm.com/secretagent-128-mp3'], color: 'cover-orange' },
  { id: 'defcon', name: 'DEF CON Radio', genre: 'Electrónica · Experimental', description: 'Sonidos electrónicos y energía digital.', urls: ['https://ice5.somafm.com/defcon-128-mp3', 'https://ice6.somafm.com/defcon-128-mp3'], color: 'cover-green' },
  { id: 'dronezone', name: 'Drone Zone', genre: 'Ambient · Instrumental', description: 'Paisajes sonoros para concentrarte.', urls: ['https://ice5.somafm.com/dronezone-128-mp3', 'https://ice2.somafm.com/dronezone-128-mp3'], color: 'cover-pink' },
]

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
  const [liked, setLiked] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off')
  const [playerOpen, setPlayerOpen] = useState(false)
  const [queueOpen, setQueueOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const audioRef = useRef<HTMLAudioElement>(null)
  const radioAudioRef = useRef<HTMLAudioElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const objectUrl = useRef<string | null>(null)
  const radioFallbackRef = useRef<{ urls: string[]; index: number } | null>(null)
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
    if (radioAudioRef.current) radioAudioRef.current.volume = nextVolume
  }

  useEffect(() => {
    getTracks().then(setTracks).catch(() => setNotice('No se pudo abrir la biblioteca local.'))
    // Ask browsers that support it to protect the local music database from automatic eviction.
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist().catch(() => false)
    }
  }, [])
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !current || current.streamUrl) return
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current)
    objectUrl.current = URL.createObjectURL(current.blob)
    audio.src = objectUrl.current
    audio.volume = gainNodeRef.current ? 1 : volume
    if (playing) audio.play().catch(() => setPlaying(false))
  }, [current])
  useEffect(() => {
    if (gainNodeRef.current && audioContextRef.current) gainNodeRef.current.gain.setTargetAtTime(volume, audioContextRef.current.currentTime, 0.015)
    else if (audioRef.current) audioRef.current.volume = volume
    if (radioAudioRef.current) radioAudioRef.current.volume = volume
  }, [volume])
  useEffect(() => () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current) }, [])

  const filtered = useMemo(() => tracks.filter(track => `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(query.toLowerCase())), [tracks, query])
  const playRadio = (station: typeof radioStations[number]) => {
    const audio = radioAudioRef.current
    audioRef.current?.pause()
    radioFallbackRef.current = { urls: station.urls, index: 0 }
    if (audio) {
      audio.pause()
      audio.removeAttribute('crossorigin')
      audio.src = station.urls[0]
      audio.volume = volume
      audio.load()
      audio.play().then(() => setPlaying(true)).catch(() => {
        setPlaying(false)
        setNotice('No se pudo iniciar esta emisora. Comprueba la conexión e inténtalo otra vez.')
      })
    }
    setCurrent({
      id: `radio-${station.id}`,
      title: station.name,
      artist: station.genre,
      album: 'Radio online',
      duration: 0,
      addedAt: Date.now(),
      blob: new Blob(),
      mimeType: 'audio/mpeg',
      streamUrl: station.urls[0],
    })
    setPlaying(true)
    setProgress(0)
    setDuration(0)
    setNotice('')
  }
  const playTrack = (track: Track) => {
    radioFallbackRef.current = null
    radioAudioRef.current?.pause()
    if (radioAudioRef.current) { radioAudioRef.current.removeAttribute('src'); radioAudioRef.current.load() }
    prepareAudioOutput()
    if (current?.id === track.id) {
      togglePlayback()
      return
    }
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
    const audio = current.streamUrl ? radioAudioRef.current : audioRef.current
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
    if (repeatMode === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0
      audioRef.current.play().catch(() => setPlaying(false))
      return
    }
    nextTrack(1)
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
      window.setTimeout(() => setNotice(''), 3500)
    }
  }
  const deleteTrack = async (track: Track) => {
    await removeTrack(track.id)
    setTracks(items => items.filter(item => item.id !== track.id))
    if (current?.id === track.id) { audioRef.current?.pause(); setCurrent(null); setPlaying(false) }
  }
  const toggleLike = (id: string) => setLiked(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])
  const title = navigation.find(item => item.id === section)?.label ?? 'Ajustes'

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setSection('home')} aria-label="SONORA, inicio">
          <span className="brand-mark"><img src="/sonora-s.svg?v=0.4.8" alt="" /></span>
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
          <div className="profile-row"><div className="profile-avatar"><img src="/sonora-s.svg?v=0.4.8" alt="" /></div><div><strong>Tu espacio</strong><small>Biblioteca personal</small></div><MoreHorizontal size={18}/></div>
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
              {filtered.length ? <TrackList tracks={filtered.slice(0,5)} current={current} playing={playing} liked={liked} onPlay={playTrack} onLike={toggleLike} onDelete={deleteTrack}/> : query ? <div className="no-results">No hay resultados para esta búsqueda.</div> : <EmptyState onImport={() => fileRef.current?.click()}/>}
            </section>
            <section className="bottom-note"><div className="note-icon"><ArrowDownToLine size={18}/></div><div><strong>Tu música también puede estar sin conexión.</strong><p>Los archivos que importes se guardan en este dispositivo, no se suben a ningún servidor.</p></div><span className="note-tag">PRIVADO</span></section>
          </>}

          {section === 'library' && <section className="section-block page-section"><div className="page-title-row"><div><span className="eyebrow">TU COLECCIÓN PERSONAL</span><h1>Mi biblioteca<span className="title-count">{tracks.length}</span></h1><p>Tus archivos de música, reunidos en un solo lugar.</p></div><button className="primary-button" onClick={() => fileRef.current?.click()}><Plus size={17}/> Añadir canciones</button></div>{tracks.length ? <TrackList tracks={filtered} current={current} playing={playing} liked={liked} onPlay={playTrack} onLike={toggleLike} onDelete={deleteTrack}/> : <EmptyState onImport={() => fileRef.current?.click()}/>}</section>}

          {section === 'playlists' && <section className="section-block page-section"><div className="page-title-row"><div><span className="eyebrow">ORDENA TU SONIDO</span><h1>Playlists</h1><p>Tus canciones, agrupadas a tu manera.</p></div></div><div className="feature-empty"><div className="feature-empty-icon"><ListMusic size={28}/></div><h3>Tu próxima banda sonora empieza aquí.</h3><p>La creación y edición de playlists llegará en la siguiente actualización.</p><span className="coming-label">EN DESARROLLO · 0.4.8</span></div></section>}

          {section === 'explore' && <section className="section-block page-section">
            <div className="page-title-row"><div><span className="eyebrow">DESCUBRE NUEVOS SONIDOS</span><h1>Explorar</h1><p>Escucha emisoras online directamente desde SONORA.</p></div></div>
            <div className="radio-intro"><div className="radio-intro-icon"><Radio size={21}/></div><div><strong>Radio en directo</strong><p>Emisoras gratuitas de SomaFM. Necesitas conexión a internet para escucharlas.</p></div><span className="radio-live-dot"/> </div>
            <div className="radio-grid">{radioStations.map(station => <article className="radio-card" key={station.id}>
              <div className={`radio-cover ${station.color}`}><AudioLines size={29}/><span>SONORA RADIO</span></div>
              <div className="radio-card-info"><span className="radio-genre">{station.genre}</span><h3>{station.name}</h3><p>{station.description}</p>
              <button className="radio-play-button" onClick={() => playRadio(station)}><Play size={15} fill="currentColor"/> Escuchar en directo</button></div>
            </article>)}</div>
            <p className="radio-attribution">Emisiones proporcionadas por <a href="https://somafm.com/" target="_blank" rel="noreferrer">SomaFM</a>. SONORA no aloja ni almacena estas emisiones.</p>
          </section>}

          {section === 'settings' && <section className="section-block page-section"><div className="page-title-row"><div><span className="eyebrow">TU EXPERIENCIA</span><h1>Ajustes</h1><p>Controla cómo funciona SONORA en este dispositivo.</p></div></div><div className="settings-panel"><div className="setting-row"><div><strong>Almacenamiento local</strong><p>Tu biblioteca se guarda en este navegador mediante IndexedDB.</p></div><span className="setting-status"><Check size={14}/> Activo</span></div><div className="setting-row"><div><strong>Versión de SONORA</strong><p>Versión 0.4.8 · radio y controles móviles mejorados.</p></div><span className="version-pill">0.4.8</span></div><div className="setting-row"><div><strong>Conexiones externas</strong><p>No hay servicios de terceros conectados.</p></div><span className="setting-status muted">Ninguna</span></div></div></section>}
        </div>
      </main>

      <footer className="player-bar">
        <div className="now-playing"><button className="now-playing-open" onClick={() => setPlayerOpen(true)} aria-label="Abrir reproductor"><span className={`mini-cover ${current ? coverColors[Math.max(0, tracks.findIndex(t => t.id === current.id)) % coverColors.length] : 'empty-cover'}`}>{current ? <Music2 size={19}/> : <AudioLines size={19}/>}</span><span className="track-meta"><strong>{current?.title ?? 'Nada sonando todavía'}</strong><small>{current?.artist ?? 'Elige una canción de tu biblioteca'}</small></span><ChevronUp className="expand-player-icon" size={15}/></button>{current && <button className={`like-button ${liked.includes(current.id) ? 'liked' : ''}`} onClick={() => toggleLike(current.id)} aria-label="Me gusta"><Heart size={17} fill={liked.includes(current.id) ? 'currentColor' : 'none'}/></button>}</div>
        <div className="player-controls"><div className="control-buttons"><button className={`player-icon mode-button ${shuffle ? 'mode-active' : ''}`} aria-label={shuffle ? 'Desactivar aleatorio' : 'Activar aleatorio'} title="Aleatorio" onClick={() => setShuffle(value => !value)}><Shuffle size={16}/></button><button className="player-icon" aria-label="Anterior" onClick={() => nextTrack(-1)}><SkipBack size={17} fill="currentColor"/></button><button className="play-button" aria-label={playing ? 'Pausar' : 'Reproducir'} onClick={togglePlayback}>{playing ? <Pause size={17} fill="currentColor"/> : <Play size={17} fill="currentColor"/>}</button><button className="player-icon" aria-label="Siguiente" onClick={() => nextTrack(1)}><SkipForward size={17} fill="currentColor"/></button><button className={`player-icon mode-button ${repeatMode !== 'off' ? 'mode-active' : ''}`} aria-label={repeatMode === 'off' ? 'Activar repetir lista' : repeatMode === 'all' ? 'Repetir una canción' : 'Desactivar repetición'} title={repeatMode === 'off' ? 'Repetir: desactivado' : repeatMode === 'all' ? 'Repetir lista' : 'Repetir una canción'} onClick={() => setRepeatMode(mode => mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off')}><Repeat size={16}/>{repeatMode === 'one' && <span className="repeat-one">1</span>}</button></div><div className="timeline">{current?.streamUrl ? <span className="live-mini">EN DIRECTO</span> : <><span>{formatTime(progress)}</span><input aria-label="Progreso" type="range" min="0" max={duration || 100} value={Math.min(progress, duration || 100)} onChange={event => { const value = Number(event.target.value); setProgress(value); if (audioRef.current) audioRef.current.currentTime = value }}/><span>{formatTime(duration)}</span></>}</div></div>
        <div className="player-extra"><Volume2 size={18}/><input aria-label="Volumen" type="range" min="0" max="1" step="0.01" value={volume} onChange={event => changeVolume(Number(event.target.value))}/><button className="queue-button" aria-label="Abrir biblioteca" onClick={() => setSection('library')}><ListMusic size={19}/></button></div>
      </footer>
      {playerOpen && <div className="full-player" role="dialog" aria-modal="true" aria-label="Reproductor de SONORA"><div className="full-player-top"><button className="full-player-close" onClick={() => setPlayerOpen(false)} aria-label="Cerrar reproductor"><X size={21}/></button><span>{current?.streamUrl ? 'RADIO EN DIRECTO' : 'REPRODUCIENDO DESDE TU BIBLIOTECA'}</span><button className="full-player-queue" onClick={() => setQueueOpen(value => !value)} aria-label="Mostrar lista"><ListMusic size={20}/></button></div><div className="full-player-content"><div className={`full-cover ${current ? coverColors[Math.max(0, tracks.findIndex(t => t.id === current.id)) % coverColors.length] : 'empty-cover'}`}>{current ? <Music2 size={68}/> : <AudioLines size={68}/>}</div><div className="full-track-info"><div><strong>{current?.title ?? 'Nada sonando todavía'}</strong><small>{current?.artist ?? 'Elige una canción de tu biblioteca'}</small></div>{current && <button className={`like-button ${liked.includes(current.id) ? 'liked' : ''}`} onClick={() => toggleLike(current.id)} aria-label="Me gusta"><Heart size={22} fill={liked.includes(current.id) ? 'currentColor' : 'none'}/></button>}</div><div className="full-timeline">{current?.streamUrl ? <div className="live-indicator"><span/> EN DIRECTO</div> : <><input aria-label="Progreso de la canción" type="range" min="0" max={duration || 100} value={Math.min(progress, duration || 100)} onChange={event => { const value = Number(event.target.value); setProgress(value); if (audioRef.current) audioRef.current.currentTime = value }}/><div><span>{formatTime(progress)}</span><span>{formatTime(duration)}</span></div></>}</div><div className="full-controls"><button className={`player-icon mode-button ${shuffle ? 'mode-active' : ''}`} aria-label="Aleatorio" onClick={() => setShuffle(value => !value)}><Shuffle size={20}/></button><button className="player-icon" aria-label="Anterior" onClick={() => nextTrack(-1)}><SkipBack size={23} fill="currentColor"/></button><button className="full-play-button" aria-label={playing ? 'Pausar' : 'Reproducir'} onClick={togglePlayback}>{playing ? <Pause size={27} fill="currentColor"/> : <Play size={27} fill="currentColor"/>}</button><button className="player-icon" aria-label="Siguiente" onClick={() => nextTrack(1)}><SkipForward size={23} fill="currentColor"/></button><button className={`player-icon mode-button ${repeatMode !== 'off' ? 'mode-active' : ''}`} aria-label="Cambiar repetición" onClick={() => setRepeatMode(mode => mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off')}><Repeat size={20}/>{repeatMode === 'one' && <span className="repeat-one">1</span>}</button></div><div className="full-player-tools"><div className="full-volume-control"><Volume2 size={18}/><input aria-label="Volumen del reproductor" type="range" min="0" max="1" step="0.01" value={volume} onChange={event => changeVolume(Number(event.target.value))}/><span>{Math.round(volume * 100)}%</span></div><button className={`full-list-toggle ${queueOpen ? 'active' : ''}`} onClick={() => setQueueOpen(value => !value)}><ListMusic size={17}/>{queueOpen ? 'Ocultar lista' : 'Ver lista'} <span>{tracks.length}</span></button></div><div className="full-player-bottom"><span>{shuffle ? 'Aleatorio activado' : 'Orden de biblioteca'}</span><span>{repeatMode === 'off' ? 'Sin repetición' : repeatMode === 'all' ? 'Repetir biblioteca' : 'Repetir canción'}</span></div>{queueOpen && <div className="full-queue-list"><h3>Tu lista de reproducción</h3>{tracks.length ? tracks.map((track, index) => <button key={track.id} className={`full-queue-track ${current?.id === track.id ? 'active' : ''}`} onClick={() => { playTrack(track); setQueueOpen(false) }}><span className="full-queue-index">{index + 1}</span><span className="full-queue-meta"><strong>{track.title}</strong><small>{track.artist}</small></span><Play size={15}/></button>) : <p>Añade canciones a tu biblioteca para verlas aquí.</p>}</div>}</div></div>}
      <audio ref={audioRef} preload="none" onTimeUpdate={event => setProgress(event.currentTarget.currentTime)} onLoadedMetadata={event => setDuration(event.currentTarget.duration || 0)} onEnded={handleEnded} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => { if (!current?.streamUrl) setPlaying(false) }}/>
      <audio ref={radioAudioRef} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => {
        const fallback = radioFallbackRef.current
        if (fallback && fallback.index < fallback.urls.length - 1) {
          fallback.index += 1
          const radio = radioAudioRef.current
          if (radio) {
            radio.src = fallback.urls[fallback.index]
            radio.load()
            radio.play().then(() => setPlaying(true)).catch(() => setPlaying(false))
          }
          return
        }
        setPlaying(false)
        setNotice('No se pudo conectar con esta emisora. Prueba otra o inténtalo más tarde.')
      }}/>
      <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus" multiple hidden onChange={event => importFiles(event.target.files)}/>
      {notice && <div className="toast"><Check size={16}/>{notice}<button onClick={() => setNotice('')} aria-label="Cerrar"><X size={15}/></button></div>}
      {importing && <div className="import-overlay"><div className="import-spinner"/><span>Preparando tu música…</span></div>}
    </div>
  )
}

function EmptyState({ onImport }: { onImport: () => void }) {
  return <div className="empty-state"><div className="empty-art"><Disc3 size={34}/><span>♪</span></div><h3>Tu música empieza aquí.</h3><p>Importa tus archivos de audio y construye una biblioteca que sea solo tuya.</p><button className="primary-button" onClick={onImport}><FolderPlus size={17}/> Importar archivos</button><small>MP3 · WAV · FLAC · M4A · OGG</small></div>
}

function TrackList({ tracks, current, playing, liked, onPlay, onLike, onDelete }: {
  tracks: Track[]; current: Track | null; playing: boolean; liked: string[]
  onPlay: (track: Track) => void; onLike: (id: string) => void; onDelete: (track: Track) => void
}) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  if (!tracks.length) return <div className="no-results">No hay resultados para esta búsqueda.</div>
  return <div className="track-table"><div className="track-table-head"><span>#</span><span>TÍTULO</span><span>ÁLBUM</span><span>FECHA AÑADIDA</span><span> </span></div>{tracks.map((track, index) => {
    const active = current?.id === track.id
    return <div className={`track-row ${active ? 'is-active' : ''}`} key={track.id}><span className="track-index">{active && playing ? <AudioLines size={15}/> : String(index + 1).padStart(2,'0')}</span><button className="track-main" onClick={() => onPlay(track)}><span className={`track-cover ${coverColors[index % coverColors.length]}`}>{active && playing ? <AudioLines size={18}/> : <Music2 size={17}/>}</span><span className="track-text"><strong>{track.title}</strong><small>{track.artist}</small></span></button><span className="track-album">{track.album}</span><span className="track-date">{new Date(track.addedAt).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</span><span className="track-actions"><button className={`like-button ${liked.includes(track.id) ? 'liked' : ''}`} onClick={() => onLike(track.id)} aria-label="Me gusta"><Heart size={16} fill={liked.includes(track.id) ? 'currentColor' : 'none'}/></button><div className="track-menu-wrap"><button className="delete-track" onClick={() => setOpenMenuId(openMenuId === track.id ? null : track.id)} aria-label="Más opciones" aria-expanded={openMenuId === track.id}><MoreHorizontal size={18}/></button>{openMenuId === track.id && <div className="track-menu"><button onClick={() => { onPlay(track); setOpenMenuId(null) }}>Reproducir</button><button onClick={() => { onLike(track.id); setOpenMenuId(null) }}>{liked.includes(track.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'}</button><button className="danger-action" onClick={() => { onDelete(track); setOpenMenuId(null) }}>Eliminar de biblioteca</button></div>}</div></span></div>
  })}</div>
}