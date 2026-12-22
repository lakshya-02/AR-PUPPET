// Prefer audible playback, falling back to muted autoplay until a real gesture.
// The preview plays once; only an explicit replay may reset an ended video.
export function mountDemo(video, reduced, doc, win, button) {
  let manual = false
  let pausedByUser = false
  let soundRequested = true
  let audioBlocked = false
  let pageAway = false
  let finished = false
  let visible = !win.IntersectionObserver
  let attempt = 0
  video.volume = 0.5
  const mayPlay = () =>
    !finished &&
    !video.ended &&
    !pageAway &&
    !doc.hidden &&
    visible &&
    !pausedByUser &&
    (!reduced.matches || manual)

  function updateButton() {
    if (!button) return
    const label = finished || video.ended ? 'Replay video' : video.paused ? 'Play video' : 'Pause video'
    button.textContent = label === 'Replay video' ? '↻' : label === 'Play video' ? '▶' : 'Ⅱ'
    button.setAttribute('aria-label', label)
    button.title = label
  }

  function sync() {
    if (!mayPlay()) {
      ++attempt
      video.pause()
      updateButton()
      return
    }
    const current = ++attempt
    video.muted = !soundRequested || audioBlocked
    if (!video.paused) return
    video.play().catch(() => {
      if (attempt !== current || !mayPlay() || video.muted) return
      audioBlocked = true
      video.muted = true
      return video.play().catch(() => updateButton())
    })
  }

  function togglePlay() {
    if (finished || video.ended) {
      finished = false
      video.currentTime = 0
      visible = true
      manual = true
      pausedByUser = false
      audioBlocked = false
    } else if (video.paused) {
      visible = true
      manual = true
      pausedByUser = false
      audioBlocked = false
    } else {
      pausedByUser = true
    }
    sync()
  }

  function unlockSound(event) {
    if (!event.isTrusted || !mayPlay() || !soundRequested || !audioBlocked) return
    audioBlocked = false
    sync()
  }
  doc.addEventListener('click', unlockSound)
  doc.addEventListener('keydown', unlockSound)
  button?.addEventListener('click', togglePlay)
  video.addEventListener('play', updateButton)
  video.addEventListener('pause', updateButton)
  video.addEventListener('ended', () => {
    finished = true
    ++attempt
    updateButton()
  })
  video.addEventListener('click', () => {
    if (audioBlocked && soundRequested && !video.paused) {
      audioBlocked = false
      sync()
    } else togglePlay()
  })
  video.addEventListener('keydown', (event) => {
    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault()
      togglePlay()
    } else if (event.key.toLowerCase() === 'm') {
      event.preventDefault()
      soundRequested = video.muted
      audioBlocked = false
      if (video.paused) video.muted = !soundRequested
      else sync()
    }
  })
  if (win.IntersectionObserver) {
    new win.IntersectionObserver(
      ([entry]) => {
        const next = entry.isIntersecting && entry.intersectionRatio >= 0.25
        if (next !== visible) {
          visible = next
          sync()
        }
      },
      { threshold: [0, 0.25] },
    ).observe(video)
  }
  doc.addEventListener('visibilitychange', sync)
  reduced.addEventListener('change', () => {
    manual = false
    sync()
  })
  win.addEventListener('pagehide', () => {
    pageAway = true
    sync()
  })
  win.addEventListener('pageshow', () => {
    pageAway = false
    sync()
  })
  sync()
}
