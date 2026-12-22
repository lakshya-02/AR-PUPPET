import { characters } from './performance.js'

const cast = Object.keys(characters)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const caption = document.querySelector('figcaption span')
const bill = document.querySelector('.bill')
const portraits = [document.querySelector('#portrait')]
let index = 0
let target = 0
let timer
let away = false

function portrait(i) {
  if (!portraits[i]) {
    const image = new Image()
    image.alt = cast[i] + ' suspended from five fingertip controls'
    image.src = '/cast-' + i + '.png'
    portraits[i] = image
  }
  return portraits[i]
}

function schedule() {
  clearTimeout(timer)
  if (away || document.hidden || reduced.matches) return
  portrait((index + 1) % cast.length)
  timer = setTimeout(() => move(1, false), 5000)
}

async function move(step, manual) {
  clearTimeout(timer)
  const next = (target = (target + step + cast.length) % cast.length)
  const incoming = portrait(next)
  try {
    await incoming.decode()
  } catch {
    if (next === target) {
      target = index
      schedule()
    }
    return
  }
  if (next !== target) return
  if (next !== index) {
    const outgoing = portraits[index]
    outgoing.removeAttribute('id')
    outgoing.setAttribute('aria-hidden', 'true')
    incoming.id = 'portrait'
    incoming.removeAttribute('aria-hidden')
    bill.append(incoming)
    if (!reduced.matches) {
      outgoing.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320 })
      incoming.animate(
        [
          { opacity: 0, transform: 'translateY(6px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 320, easing: 'ease-out' },
      )
    }
    index = next
    caption.setAttribute('aria-live', manual ? 'polite' : 'off')
    document.querySelector('#actor').textContent = cast[index]
    document.querySelector('#counter').textContent = '0' + (index + 1) + ' / 0' + cast.length
  }
  schedule()
}

document.querySelectorAll('figcaption button').forEach((button, i) => {
  button.onclick = () => move(i ? 1 : -1, true)
})

const demoVideo = document.querySelector('#demo-video')
const demoToggle = document.querySelector('#demo-toggle')
const demoSoundToggle = document.querySelector('#demo-sound')
if (demoVideo && demoToggle && demoSoundToggle) {
  let demoVisible = false
  let userPaused = false
  let manualPlay = false
  const supportsIntersectionObserver = 'IntersectionObserver' in window

  function updateDemoToggle() {
    const playing = !demoVideo.paused
    demoToggle.textContent = playing ? 'Pause preview' : 'Play preview'
    demoToggle.setAttribute('aria-label', playing ? 'Pause video preview' : 'Play video preview')
  }

  function updateDemoSoundToggle() {
    const soundOn = !demoVideo.muted
    demoSoundToggle.textContent = soundOn ? 'Sound on' : 'Sound off'
    demoSoundToggle.setAttribute('aria-label', soundOn ? 'Mute video sound' : 'Turn video sound on')
    demoSoundToggle.setAttribute('aria-pressed', String(soundOn))
  }

  function syncDemoPlayback() {
    const shouldPlay = demoVisible && !document.hidden && !userPaused && (!reduced.matches || manualPlay)
    if (!shouldPlay) {
      demoVideo.pause()
      updateDemoToggle()
      return
    }
    demoVideo.play().catch(updateDemoToggle)
  }

  demoVideo.addEventListener('play', updateDemoToggle)
  demoVideo.addEventListener('pause', updateDemoToggle)
  demoVideo.addEventListener('volumechange', updateDemoSoundToggle)
  demoToggle.addEventListener('click', () => {
    if (demoVideo.paused) {
      userPaused = false
      manualPlay = true
      demoVisible = true
    } else {
      userPaused = true
      manualPlay = false
    }
    syncDemoPlayback()
  })
  demoSoundToggle.addEventListener('click', () => {
    demoVideo.muted = !demoVideo.muted
    updateDemoSoundToggle()
  })
  if (supportsIntersectionObserver) {
    new IntersectionObserver(
      ([entry]) => {
        demoVisible = entry.isIntersecting && entry.intersectionRatio >= 0.35
        syncDemoPlayback()
      },
      { threshold: [0, 0.35] },
    ).observe(demoVideo)
  }
  document.addEventListener('visibilitychange', syncDemoPlayback)
  reduced.addEventListener('change', syncDemoPlayback)
  window.addEventListener('pagehide', () => demoVideo.pause())
  window.addEventListener('pageshow', syncDemoPlayback)
  updateDemoToggle()
  updateDemoSoundToggle()
}

function reset() {
  target = index
  schedule()
}

document.addEventListener('visibilitychange', reset)
reduced.addEventListener('change', reset)
window.addEventListener('pagehide', () => {
  away = true
  reset()
})
window.addEventListener('pageshow', () => {
  away = false
  reset()
})
schedule()
