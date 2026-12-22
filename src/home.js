import { characters } from './performance.js'
const cast = Object.keys(characters)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const rotation = document.querySelector('#rotation')
const caption = document.querySelector('figcaption span')
const bill = document.querySelector('.bill')
const portraits = [document.querySelector('#portrait')]
const dots = cast.map(() => rotation.appendChild(document.createElement('i')))
let index = 0,
  target = 0,
  timer,
  paused = false,
  away = false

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
  rotation.hidden = reduced.matches
  rotation.setAttribute('aria-label', paused ? 'Resume character rotation' : 'Pause character rotation')
  dots.forEach((dot, i) => dot.classList.toggle('current', i === index))
  if (away || document.hidden || paused || reduced.matches) return
  portrait((index + 1) % cast.length)
  timer = setTimeout(() => move(1, false), 3000)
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
function reset() {
  target = index
  schedule()
}
rotation.onclick = () => {
  paused = !paused
  reset()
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
