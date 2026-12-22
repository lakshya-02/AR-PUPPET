import { openCamera, release, cameras } from './camera.js'
import './style.css'
import { track } from './capture.js'
import { Quality } from './quality.js'
const quality = new Quality()
import { AudioEngine, Guitar } from './music.js'
import { createPuppet } from './puppet.js'
import { fingers, parts, colors, remap, project, controls, clamp } from './tracking.js'

import { characters, perform, recognize, cue } from './performance.js'
import { Springs, settings, presets, ranges } from './physics.js'
import { Hand, assign, observations } from './hands.js'
const $ = (selector) => document.querySelector(selector)
const stage = $('#stage'),
  video = $('video'),
  metrics = $('#metrics')
const mirror = $('#mirror'),
  strings = $('#strings'),
  calibrate = $('#calibrate')
const sensitivity = $('#sensitivity'),
  smoothing = $('#smoothing')
const camera = $('#camera'),
  status = $('#status'),
  notice = $('#notice')
let session, render, animation, feedback
const audio = new AudioEngine()
let frames = 0,
  detections = 0,
  physicsMs = 0,
  since = 0,
  debugTimer
$('#debug').onchange = () => {
  clearInterval(debugTimer)
  metrics.hidden = !$('#debug').checked
  if (metrics.hidden) return
  since = performance.now()
  frames = detections = physicsMs = 0
  metrics.textContent = 'Measuring…'
  debugTimer = setInterval(report, 1000)
}
function report() {
  const now = performance.now()
  const seconds = (now - since) / 1000
  const count = cast.filter((p) => p.hand.tracking).length
  metrics.textContent = [
    (frames / seconds).toFixed(1) + ' FPS · ' + (detections / seconds).toFixed(1) + ' Hz tracking',
    count + ' hands · ' + (physicsMs / Math.max(1, frames)).toFixed(3) + ' ms physics',
    ...cast.map(
      (p) =>
        p.name +
        ' · side ' +
        (p.hand.tracking ? Math.round(p.hand.pose.confidence * 100) + '%' : '—') +
        ' · ' +
        (p.gesture || p.action || p.assist) +
        ' · ' +
        p.guitar.hits +
        ' hits ' +
        p.guitar.lastEvent,
    ),
  ].join('\n')
  since = now
  frames = detections = physicsMs = 0
}
let mode = 'Solo',
  duo = false,
  editing = 0
const preview = [
  [-2.76, 3.38],
  [-1.46, 3.82],
  [0, 4.06],
  [1.48, 3.82],
  [2.72, 3.38],
]
const neutral = preview.map(([x, y]) => ({ x: x / 3, y: y / 3 }))

function defaults(index) {
  return {
    index,
    parts: null,
    name: index ? 'B' : 'A',
    guitar: new Guitar(),
    character: index ? 'Folk Dancer' : 'Street Star',
    assist: 'Manual',
    action: '',
    started: -Infinity,
    recognize: false,
    gesture: '',
    physics: settings(),
    preset: Object.keys(presets)[0],
    sensitivity: 1.2,
    smoothing: 35,
    mapping: fingers.map((_, i) => i),
    dots: neutral.slice(),
    target: neutral.slice(),
    dynamics: new Springs(),
  }
}
const players = [0, 1].map((index) => ({ ...defaults(index), hand: new Hand() }))
const selected = () => players[editing]
let cast = [players[0]]
function clearHands() {
  for (const p of players) {
    p.hand = new Hand()
    p.frame = null
    p.guitar.resetInput()
    p.guitar.lastHit = -Infinity
    p.gesture = p.action = ''
    p.started = -Infinity
    p.dynamics = new Springs()
  }
  updateCalibration()
}
function updateCalibration() {
  const hand = selected().hand
  calibrate.disabled = !session || !hand.tracking || !hand.pose.open
}
const selects = fingers.map((finger, i) => {
  const row = document.createElement('label')
  row.style.setProperty('--color', colors[i])
  row.append(finger)
  const select = document.createElement('select')
  parts.forEach((part, j) => select.add(new Option(part, j)))
  select.value = i
  select.onchange = () => {
    selected().mapping = remap(selected().mapping, i, Number(select.value))
    refresh()
  }
  row.append(select)
  $('#mapping').append(row)

  return select
})
for (const player of players)
  player.handles = fingers.map((finger, i) => {
    const button = document.createElement('button')
    button.className = 'dot'
    button.style.setProperty('--color', colors[i])
    // Sample the gesture on input. A slow draw can miss a short strum completely.
    function sampleGuitar(time) {
      if (!session && player.character === 'Guitarist') readGuitar(player, player.target, neutral, time)
    }
    function moveTo(x, y, time) {
      const w = stage.clientWidth,
        h = stage.clientHeight
      const frame = previewFrame(player, w, h)
      player.target[i] = {
        x: (clamp(x, 22, w - 22) - frame.x) / (frame.scale * 3),
        y: (clamp(y, 22, h - 22) - frame.y) / (frame.scale * 3),
      }
      sampleGuitar(time)
      schedule()
    }
    button.onpointerdown = (e) => {
      if (player.character === 'Guitarist') soundOn()
      sampleGuitar(e.timeStamp)
      button.setPointerCapture(e.pointerId)
    }
    button.onpointermove = (e) => {
      if (!button.hasPointerCapture(e.pointerId)) return
      const rect = stage.getBoundingClientRect()
      moveTo(e.clientX - rect.left, rect.bottom - e.clientY, e.timeStamp)
    }
    button.onkeydown = (e) => {
      const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[
        e.key
      ]
      if (!delta) return
      e.preventDefault()
      const frame = previewFrame(player, stage.clientWidth, stage.clientHeight)
      moveTo(
        frame.x + player.target[i].x * frame.scale * 3 + delta[0] * 12,
        frame.y + player.target[i].y * frame.scale * 3 + delta[1] * 12,
        e.timeStamp,
      )
    }
    $('#markers').append(button)
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    line.setAttribute('stroke', colors[i])
    const pin = document.createElementNS(line.namespaceURI, 'circle')
    pin.setAttribute('fill', colors[i])
    pin.setAttribute('stroke', 'none')
    $('#threads').append(line, pin)
    return { button, line, pin }
  })

function previewFrame(player, w, h) {
  const compact = w < 580 || duo
  const scale = Math.min(w / (duo ? 13.3 : 6.6), h / (compact ? 10.4 : 9))
  const x = duo ? w * (player.index ? 0.75 : 0.25) : w / 2 + (compact ? 0 : scale * 0.23),
    y = h * (compact ? 0.463 : 0.5)
  const markers = player.dots.map((pt) => ({ x: x + pt.x * scale * 3, y: y + pt.y * scale * 3 }))
  return { x, y, scale, angle: 0, side: 1, markers }
}
function schedule() {
  if (!animation) animation = requestAnimationFrame(draw)
}
function prepare(p, w, h, now) {
  const { hand, dynamics, mapping, sensitivity } = p
  p.preview = !session
  let motion
  if (session) {
    p.alpha = hand.neutral ? hand.opacity(now) : 0
    if (!p.alpha) {
      if (p.frame) {
        p.frame = null
        p.dynamics = new Springs()
      }
      return
    }
    if (!p.frame) p.visibleSince = now
    p.alpha *= clamp((now - p.visibleSince + 10) / 120, 0, 1)
    p.frame = project(hand.pose, video.videoWidth, video.videoHeight, w, h, mirror.checked)
    p.frame.scale /= 4.25
    motion = controls(hand.pose.local, hand.neutral, mapping, sensitivity)
    schedule()
  } else {
    p.alpha = 1
    const t = 1 - Math.exp(-16 / (4 + p.smoothing * 0.85))
    p.dots = p.dots.map((pt, i) => {
      const dx = p.target[i].x - pt.x,
        dy = p.target[i].y - pt.y
      if (Math.hypot(dx, dy) < 0.001) return p.target[i]
      schedule()
      return { x: pt.x + dx * t, y: pt.y + dy * t }
    })
    p.frame = previewFrame(p, w, h)
    motion = controls(p.dots, neutral, mapping, sensitivity)
  }
  if (p.character === 'Guitarist') {
    const elapsed = now - p.guitar.lastHit
    p.stroke =
      elapsed >= 0 && elapsed < 250 ? -0.45 * p.guitar.velocity * Math.sin((elapsed * Math.PI) / 125) : 0
    if (elapsed < 460) schedule()
  }
  const began = metrics.hidden ? 0 : performance.now()
  p.motion = dynamics.advance(motion, p.frame, now, p.physics, characters[p.character]?.speed || 1)
  if (!metrics.hidden) physicsMs += performance.now() - began
  const other = players[1 - p.index]
  p.toward = duo && other.frame ? Math.sign(other.frame.x - p.frame.x) * p.frame.side : 1
  if (perform(p, now)) schedule()
  if (dynamics.moving) schedule()
}
function draw(now) {
  animation = 0
  if (!render || camera.disabled) return
  const w = stage.clientWidth,
    h = stage.clientHeight
  if (!w || !h) return
  for (const p of cast) prepare(p, w, h, now)
  render(w, h, cast, $('#warm').checked, quality.performance(now, $('#quality').value))
  for (const p of cast) drawStrings(p, h)
  frames++
  const label = cast
    .filter((p) => p.character === 'Guitarist')
    .map((p) => p.name + ' · ' + (now - p.guitar.lastHit < 450 ? p.guitar.lastEvent : p.guitar.chord))
    .join('    ')
  if ($('#note').textContent !== label) $('#note').textContent = label
  if ($('#note').hidden !== !label) $('#note').hidden = !label
  $('#note').classList.toggle(
    'playing',
    cast.some((p) => now - p.guitar.lastHit < 230),
  )
}
function drawStrings({ handles, frame, ends, mapping, alpha }, h) {
  const size = session
    ? clamp((frame?.scale || 0) * 0.34, 9, 20)
    : clamp(frame.scale * 0.3, duo ? 12 : 16, 34)
  handles.forEach(({ button, line, pin }, i) => {
    button.style.opacity = line.style.opacity = pin.style.opacity = alpha
    if (!alpha) return
    button.style.setProperty('--size', size + 'px')
    line.style.strokeWidth = clamp(size * 0.084, 1.55, 2.65)
    const { x, y } = frame.markers[i],
      end = ends[mapping[i]]
    button.style.left = x + 'px'
    button.style.top = h - y + 'px'
    line.setAttribute('x1', x)
    line.setAttribute('y1', h - y)
    line.setAttribute('x2', end.x)
    line.setAttribute('y2', h - end.y)
    pin.setAttribute('cx', end.x)
    pin.setAttribute('cy', h - end.y)
    pin.setAttribute('r', size * 0.145)
  })
}

function setVolume() {
  slider($('#volume'), +$('#volume').value)
  audio.volume($('#mute').checked ? 0 : $('#volume').value / 100)
}
async function soundOn() {
  try {
    if (!(await audio.enable())) return false
    setVolume()
    return true
  } catch {
    stopAudio()
    message('Audio unavailable. Allow sound in the browser and press Strum.')
    return false
  }
}
function play(p, event) {
  if (!event) return
  if (p === selected()) $('#chord').value = p.guitar.chord
  if (!audio.play(event) && !$('#mute').checked) message('Press Strum to enable sound.')
  schedule()
}
function readGuitar(p, local, neutral, now) {
  const chord = p.guitar.chord
  play(p, p.guitar.read(local, neutral, now))
  if (p === selected() && chord !== p.guitar.chord) $('#chord').value = p.guitar.chord
}
$('#volume').oninput = setVolume
$('#mute').onchange = setVolume
$('#backing').onchange = async () => {
  if ($('#backing').checked && !(await soundOn())) $('#backing').checked = false
  audio.backing($('#backing').checked)
}
$('#chord').onchange = (e) => {
  const g = selected().guitar
  g.chord = e.target.value
  g.next = false
  g.lastHit = -Infinity
  schedule()
}
$('#autoChord').onchange = (e) => {
  const g = selected().guitar
  g.assisted = e.target.checked
  g.next = false
}
$('#strumGain').oninput = (e) => {
  selected().guitar.sensitivity = e.target.value / 100
  slider(e.target, +e.target.value)
}
Array.from($('#play').children).forEach(
  (b, i) =>
    (b.onclick = async () => {
      const p = selected()
      if (await soundOn()) {
        message()
        play(p, p.guitar.strike(i, 0.88, performance.now()))
      }
    }),
)
$('#partner').onchange = () => setMode('Music')
for (const name in characters) $('#character').add(new Option(name, name))
const imported = new Option('Imported', 'Imported')
$('#character').add(imported)
let importId = 0
$('#model').onchange = async (e) => {
  const file = e.target.files[0],
    p = selected()
  if (!file) return
  e.target.value = ''
  const id = ++importId
  e.target.disabled = true
  try {
    const { loadPuppet } = await import('./import.js')
    const parts = await loadPuppet(file)
    if (id !== importId) return
    p.parts = parts
    p.character = 'Imported'
    refresh()
    message()
  } catch {
    if (id !== importId) return
    message(
      'Choose a self-contained GLB or glTF under 12 MB with the 14 rigid parts listed in the README.',
    )
    feedback = setTimeout(() => message(), 5000)
  } finally {
    e.target.disabled = false
  }
}
$('#character').onchange = (e) => {
  const p = selected()
  importId++
  p.character = e.target.value
  if (p.character === 'Guitarist') {
    soundOn()
    p.guitar.resetInput()
    $('#sound').open = true
  }
  refresh()
}
$('#assist').onchange = (e) => {
  selected().assist = e.target.value
  refresh()
}
$('#recognize').onchange = (e) => {
  selected().recognize = e.target.checked
  selected().gesture = ''
}
function act(p, name, now) {
  cue(p, name, now)
  if (name === 'Wave' && duo && mode === 'Theatre') cue(players[1 - p.index], 'Nod', now)
  schedule()
}
for (const b of $('#cues').children) b.onclick = () => act(selected(), b.textContent, performance.now())
$('#sync').onclick = () => {
  const assist = players.every((p) => p.assist === 'Dance') ? 'Manual' : 'Dance'
  for (const p of players) p.assist = assist
  refresh()
}
for (const id of ['warm', 'floor', 'curtains']) $('#' + id).onchange = refresh
const preset = $('#preset')
for (const name in presets) preset.add(new Option(name, name))
preset.add(new Option('Custom', 'Custom'))
preset.lastChild.disabled = true
preset.onchange = () => {
  const p = selected()
  p.preset = preset.value
  p.physics = settings(p.preset)
  refresh()
}
for (const [key, [name, min, max]] of Object.entries(ranges)) {
  const label = document.createElement('label')
  label.className = 'slider'
  const input = Object.assign(document.createElement('input'), { id: key, type: 'range', min, max })
  const output = document.createElement('output')
  output.setAttribute('for', key)
  label.append(name, input, output)
  $('#physics').append(label)
  input.oninput = (e) => {
    selected().physics[key] = +e.target.value
    selected().preset = 'Custom'
    refresh()
  }
}
function slider(input, value, suffix = '%') {
  input.value = value
  input.nextElementSibling.value = value + suffix
}
function refresh() {
  const active = selected()
  selects.forEach((select, i) => (select.value = active.mapping[i]))
  for (const p of players) {
    p.handles.forEach(({ button, line, pin }, i) => {
      button.setAttribute(
        'aria-label',
        p.name + ' · ' + fingers[i] + ' controls ' + parts[p.mapping[i]] + '. Use arrow keys to move.',
      )
      button.disabled = !!session
      button.hidden = !cast.includes(p) || !$('#showMarkers').checked
      line.style.display = pin.style.display = cast.includes(p) ? '' : 'none'
    })
  }
  for (const b of $('#modes').children) b.setAttribute('aria-pressed', b.textContent === mode)
  for (const b of $('#players').children)
    b.setAttribute('aria-pressed', b === $('#players').children[editing])
  $('#players').hidden = !duo
  stage.classList.toggle('duo', duo)
  video.classList.toggle('mirrored', mirror.checked)
  $('#threads').style.display = strings.checked ? '' : 'none'
  $('#hint').style.visibility = $('#showMarkers').checked ? '' : 'hidden'
  $('#sync').hidden = !duo
  $('#sync').textContent = players.every((p) => p.assist === 'Dance') ? 'Stop dance' : 'Dance together'
  const lead = mode === 'Music' && editing === 0
  $('#character').disabled = lead
  $('#character').title = lead ? 'Music uses the acoustic Guitarist' : 'Select character'
  $('#import').hidden = lead
  $('#actions').hidden = mode === 'Music'
  $('#theatre').hidden = mode !== 'Theatre'
  imported.hidden = imported.disabled = !active.parts
  $('#character').value = active.character
  $('#assist').value = active.assist
  $('#recognize').checked = active.recognize
  $('#drapes').hidden = !$('#curtains').checked
  $('#boards').hidden = !$('#floor').checked
  stage.classList.toggle('warm', $('#warm').checked)
  $('#partnerRow').hidden = mode !== 'Music'
  $('#guitar').hidden = active.character !== 'Guitarist'
  $('#chord').value = active.guitar.chord
  $('#autoChord').checked = active.guitar.assisted
  slider($('#strumGain'), active.guitar.sensitivity * 100)
  setVolume()
  preset.value = active.preset
  preset.title = active.preset
  for (const key in ranges) slider($('#' + key), active.physics[key])
  slider(sensitivity, active.sensitivity, '×')
  slider(smoothing, active.smoothing)
  updateCalibration()
  schedule()
}
const saved = new Map()
function setMode(name) {
  if (mode !== name) {
    saved.set(
      mode,
      players.map(({ character, assist }) => ({ character, assist })),
    )
    const memory = saved.get(name)
    if (memory) players.forEach((p, i) => Object.assign(p, memory[i]))
    else if (mode === 'Music')
      players.forEach((p, i) => {
        const d = defaults(i)
        p.character = d.character
        p.assist = 'Manual'
      })
    if (name !== 'Music') $('#sound').open = false
    if (mode === 'Music' && !players.some((p) => p.character === 'Guitarist')) stopAudio()
  }
  importId++
  if (mode !== name && (mode === 'Theatre' || name === 'Theatre')) {
    const theatre = name === 'Theatre'
    for (const id of ['warm', 'floor', 'curtains']) $('#' + id).checked = theatre
    if (theatre && !saved.has(name) && players[0].character === 'Street Star')
      players[0].character = 'Kathputli'
    $('#actions').open = theatre
  }
  if (name === 'Music' && mode !== 'Music') {
    $('#partner').checked = duo
    players[0].character = 'Guitarist'
    if (!saved.has(name)) players[0].assist = 'Manual'
    players[0].guitar.resetInput()
    if (!saved.has(name)) players[1].assist = 'Dance'
    $('#sound').open = true
    soundOn()
  }
  if (!session) status.textContent = 'Camera off'
  mode = name
  const two = name === 'Music' ? $('#partner').checked : name !== 'Solo'
  if (two !== duo) {
    duo = two
    cast = duo ? players : [players[0]]
    clearHands()
  }
  editing = 0
  refresh()
}
for (const b of $('#modes').children) b.onclick = () => setMode(b.textContent)
Array.from($('#players').children).forEach(
  (b, i) =>
    (b.onclick = () => {
      editing = i
      refresh()
    }),
)
for (const input of [sensitivity, smoothing])
  input.oninput = () => {
    selected()[input.id] = +input.value
    refresh()
  }
for (const input of [strings, $('#showMarkers')]) input.oninput = refresh
$('#reset').onclick = () => {
  stopAudio()
  $('#quality').value = 'Auto'
  $('#volume').value = 65
  $('#mute').checked = false
  $('#debug').checked = false
  $('#debug').onchange()
  for (const p of players) Object.assign(p, defaults(p.index))
  for (const id of ['warm', 'floor', 'curtains']) $('#' + id).checked = false
  mirrors.user = true
  mirrors.environment = false
  mirror.checked = mirrors[preferred]
  strings.checked = $('#showMarkers').checked = true
  saved.clear()
  mode = 'Solo'
  setMode('Solo')
}
if (!('commandForElement' in HTMLButtonElement.prototype))
  $('#help').onclick = () => $('dialog').showModal()
const expand = $('#expand')
expand.onclick = () => {
  const full = stage.classList.toggle('expanded')
  $('header').inert = full
  expand.title = full ? 'Exit expanded stage' : 'Expand stage'
  expand.setAttribute('aria-label', expand.title)
  expand
    .querySelector('path')
    .setAttribute(
      'd',
      full ? 'M3 8h5V3m8 0v5h5m0 8h-5v5m-8 0v-5H3' : 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5',
    )
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stage.classList.contains('expanded')) expand.click()
})

function message(text = '') {
  clearTimeout(feedback)
  notice.hidden = !text
  notice.textContent = text
}
calibrate.onclick = () => {
  if (!selected().hand.calibrate()) return
  selected().guitar.resetInput()
  message('Neutral pose saved')
  feedback = setTimeout(() => message(), 1500)
  schedule()
}

const flip = $('#flip')
let preferred = 'user'
const mirrors = { user: true, environment: false }
mirror.oninput = () => {
  mirrors[preferred] = mirror.checked
  refresh()
}
$('#panel').onclick = () =>
  $('#panel').setAttribute('aria-expanded', String($('#panel').getAttribute('aria-expanded') !== 'true'))
function disconnect() {
  flip.hidden = true
  session?.dispose?.()
  session = null
  release(video.srcObject)
  video.srcObject = null
  stage.classList.remove('tracked')
  clearHands()
}
function stopAudio() {
  audio.stop()
  $('#backing').checked = false
}
function stop(error) {
  stopAudio()
  disconnect()
  $('#debug').checked = false
  $('#debug').onchange()
  for (const player of players) player.assist = 'Manual'
  calibrate.disabled = true
  stage.classList.remove('live', 'tracked')
  status.textContent = 'Camera off'
  camera.querySelector('span').textContent = 'Start camera'
  message(error)
  refresh()
}

function onHands(hands, sourceWidth, sourceHeight) {
  detections++
  const poses = observations(hands, sourceWidth, sourceHeight)
  const now = performance.now()
  const matches = assign(
    players.map((p) => p.hand),
    poses,
    now,
    duo,
  )
  let count = 0
  for (const player of cast) {
    const hand = player.hand
    hand.accept(matches[player.index], now, player.smoothing / 100)
    if (!hand.tracking) player.guitar.resetInput()
    if (hand.tracking && hand.neutral) {
      count++
      if (player.character === 'Guitarist') readGuitar(player, hand.pose.local, hand.neutral, now)
      if (mode !== 'Music' && player.recognize) {
        const gesture = recognize(hand.pose.local, hand.neutral)
        if (gesture && !player.gesture && now - player.started > 650) act(player, gesture, now)
        player.gesture = gesture
      }
    }
  }
  stage.classList.toggle('tracked', count > 0)
  updateCalibration()
  const hand = selected().hand
  const text = duo
    ? cast
        .map(
          (p) =>
            p.name + ' · ' + (p.hand.tracking ? (p.hand.neutral ? 'Tracking' : 'Open hand') : 'Waiting'),
        )
        .join('   ')
    : count
      ? 'Tracking hand'
      : hand.neutral
        ? 'Hand lost'
        : hand.stable
          ? 'Hold still'
          : 'Show an open hand'
  if (status.textContent !== text) status.textContent = text
  schedule()
}
async function start(previous = null, recovering = null) {
  if (camera.disabled || session || document.hidden) return
  if (!navigator.mediaDevices?.getUserMedia)
    return message('Camera access requires HTTPS or localhost and a supported browser.')
  const current = {}
  session = current
  clearHands()
  message()
  if (!previous && !recovering && cast.some((p) => p.character === 'Guitarist')) soundOn()
  camera.querySelector('span').textContent = 'Stop camera'
  status.textContent = previous
    ? 'Switching camera…'
    : recovering
      ? 'Restoring camera…'
      : 'Allow camera access'
  stage.classList.add('live')
  refresh()
  try {
    const result = await openCamera(
      previous?.next || recovering?.side || preferred,
      previous,
      () => session === current,
      recovering?.id,
    )
    if (!result) return
    const { stream } = result
    if (session !== current) return release(stream)
    Object.assign(current, result)
    preferred = current.side
    mirror.checked = mirrors[preferred]
    refresh()
    video.srcObject = stream
    stream.getVideoTracks()[0].onended = () => {
      if (session === current) stop('Camera disconnected. Reconnect it and start again.')
    }
    await video.play()
    if (session !== current) return
    status.textContent = 'Loading hand tracker'
    current.dispose = track(
      video,
      () => cast.length,
      clearHands,
      () => {
        status.textContent = 'Show an open hand'
        if (recovering) {
          message('Could not switch cameras. Restored the previous view.')
          feedback = setTimeout(() => message(), 4000)
        }
        cameras(current).then((available) => {
          if (session !== current) return
          flip.hidden = !available
          flip.title = current.next === 'user' ? 'Switch to front camera' : 'Switch to rear camera'
          flip.setAttribute('aria-label', flip.title)
        })
      },
      onHands,
      () => {
        if (session === current) stop('Hand tracking failed. Check your connection and start again.')
      },
    )
  } catch (e) {
    if (session !== current) return
    if (previous) {
      disconnect()
      return start(null, previous)
    }
    const errors = {
      NotAllowedError:
        'Camera permission denied. Allow camera access in your browser settings and try again.',
      OverconstrainedError: 'Rear camera unavailable. Choose Front and start again.',
      NotFoundError: 'No camera found. Connect a webcam and try again.',
      NotReadableError: 'Camera unavailable. Close other apps using it and try again.',
    }
    stop(errors[e.name] || 'Could not start the camera. Check browser permissions and try again.')
  }
}
$('#quality').onchange = schedule
flip.onclick = () => {
  if (flip.hidden || !session?.next) return
  const previous = session
  disconnect()
  start(previous)
}
camera.onclick = () => (session ? stop() : start())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (session) stop('Camera stopped while away. Start again when ready.')
    else stopAudio()
  }
})
const canvas = $('canvas')
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault()
  camera.disabled = true
  stop('Graphics interrupted. Wait for recovery or reload the page.')
})
canvas.addEventListener('webglcontextrestored', () => {
  if (!render) return
  camera.disabled = false
  message()
  schedule()
})
window.addEventListener('pagehide', () => stop())
new ResizeObserver(schedule).observe(stage)
try {
  render = createPuppet($('canvas'))
  refresh()
} catch {
  camera.disabled = true
  message('3D rendering requires WebGL 2. Enable hardware acceleration or try another browser.')
}
