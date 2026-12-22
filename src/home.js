import { characters } from './performance.js'
const cast = Object.keys(characters)
let index = 0
const portrait = document.querySelector('#portrait')
document.querySelectorAll('figcaption button').forEach((button, i) => {
  button.onclick = () => {
    index = (index + (i ? 1 : -1) + cast.length) % cast.length
    portrait.src = '/cast-' + index + '.png'
    portrait.alt = cast[index] + ' suspended from five fingertip controls'
    document.querySelector('#actor').textContent = cast[index]
    document.querySelector('#counter').textContent = '0' + (index + 1) + ' / 0' + cast.length
  }
})
