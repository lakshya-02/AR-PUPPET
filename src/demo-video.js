// Browser autoplay policies may reject audible playback before a real gesture.
// Prefer sound, then keep the loop running muted until the user interacts.
export function mountDemo(video, reduced, doc, win) {
  let manual = false
  let pausedByUser = false
  let soundRequested = true
  let pageAway = false
  let attempt = 0
  const mayPlay = () => !pageAway && !doc.hidden && !pausedByUser && (!reduced.matches || manual)

  function sync() {
    const current = ++attempt
    if (!mayPlay()) {
      video.pause()
      return
    }
    video.muted = !soundRequested
    video.play().catch(() => {
      if (attempt !== current || !mayPlay() || video.muted) return
      video.muted = true
      return video.play().catch(() => {})
    })
  }

  function togglePlay() {
    if (video.paused) {
      manual = true
      pausedByUser = false
    } else {
      pausedByUser = true
    }
    sync()
  }

  function unlockSound(event) {
    if (!event.isTrusted || !mayPlay() || !soundRequested || !video.muted) return
    sync()
  }
  doc.addEventListener('click', unlockSound)
  doc.addEventListener('keydown', unlockSound)
  video.addEventListener('click', () => {
    if (video.muted && soundRequested && !video.paused) sync()
    else togglePlay()
  })
  video.addEventListener('keydown', (event) => {
    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault()
      togglePlay()
    } else if (event.key.toLowerCase() === 'm') {
      event.preventDefault()
      soundRequested = video.muted
      if (video.paused) video.muted = !soundRequested
      else sync()
    }
  })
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
