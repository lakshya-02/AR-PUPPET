import { openCamera, release, cameras } from './camera.js'
import './style.css'
import { track } from './capture.js'
import { keyframeTime, parseSequence, sampleSequence, sequenceDuration } from './animation.js'
import { Timeline } from './timeline.js'
import { SoloPop, popBeatMs } from './pop.js'
import { drawHandFocus, handFocusRegion } from './hand-focus.js'
import { StageCast, releasedCharacter, defaultCharacter, phoneProfile } from './stage-cast.js'
import { createRecording } from './recording.js'
import { createVoiceController, voiceBlockReason } from './voice.js'
import { Quality } from './quality.js'
const quality = new Quality()
import { AudioEngine, Guitar } from './music.js'
import { createPuppet } from './puppet.js'
import {
  fingers,
  parts,
  colors,
  remap,
  project,
  groundedHangFrame,
  controls,
  clamp,
  compactPortrait,
} from './tracking.js'

import {
  characters,
  createJesterInteraction,
  autoDanceEligible,
  FolkClock,
  DuoMotionGate,
  GreetingGate,
  SoloResponseGate,
  MobileDanceGate,
  jesterHands,
  perform,
  recognize,
  cue,
  resetJesterInteraction,
  resetJesterInput,
  updateJesterInteraction,
} from './performance.js'
import {
  Springs,
  AutoMotionStyle,
  characterMotionSettings,
  resolveDuoCollision,
  settings,
  presets,
  ranges,
} from './physics.js'
import { Hand, assign, observations } from './hands.js'
import { poseRig } from './rig.js'
const $ = (selector) => document.querySelector(selector)
const stage = $('#stage'),
  video = $('video'),
  metrics = $('#metrics')
const mirror = $('#mirror'),
  strings = $('#strings'),
  silken = $('#silken'),
  foley = $('#foley'),
  calibrate = $('#calibrate')
const duoCollisionState = { lastClack: -Infinity, slip: 0 }
const sensitivity = $('#sensitivity'),
  smoothing = $('#smoothing')
const camera = $('#camera'),
  status = $('#status'),
  notice = $('#notice')
let session, render, animation, feedback, recording, recordingUrl, sequenceUrl, cleanBeforeRecording
const audio = new AudioEngine()
const folkClock = new FolkClock()
const popClock = new FolkClock()
const soloPop = new SoloPop()
let cameraDiagnostic = 'camera: idle',
  rawHands = 0,
  usableHands = 0
let frames = 0,
  detections = 0,
  trackingMs = 0,
  physicsMs = 0,
  since = 0,
  debugTimer,
  lastTrackingReport = ''
const trackingInfo = $('#tracking-info')
trackingInfo.onclick = () => {
  $('#debug').checked = !$('#debug').checked
  $('#debug').onchange()
}
$('#debug').onchange = () => {
  clearInterval(debugTimer)
  metrics.hidden = !$('#debug').checked
  trackingInfo.setAttribute('aria-expanded', String(!metrics.hidden))
  if (metrics.hidden) return
  if (!session && lastTrackingReport) {
    metrics.textContent = lastTrackingReport
    return
  }
  since = performance.now()
  frames = detections = trackingMs = physicsMs = 0
  metrics.textContent = 'Measuring…'
  debugTimer = setInterval(report, 1000)
}
function report() {
  const now = performance.now()
  const seconds = Math.max(0.001, (now - since) / 1000)
  const count = stageCast.cast.filter((p) => p.hand.tracking).length
  const track = video.srcObject?.getVideoTracks?.()[0]
  metrics.textContent = [
    (frames / seconds).toFixed(1) + ' FPS · ' + (detections / seconds).toFixed(1) + ' Hz tracking',
    (trackingMs / Math.max(1, detections)).toFixed(1) + ' ms capture + inference',
    cameraDiagnostic +
      ' | ' +
      video.videoWidth +
      'x' +
      video.videoHeight +
      ' | ready ' +
      video.readyState +
      (video.paused ? ' paused' : ' playing') +
      ' | time ' +
      video.currentTime.toFixed(1) +
      (track ? ' | track ' + track.readyState + (track.muted ? ' muted' : '') : ''),
    rawHands + ' raw / ' + usableHands + ' usable observations',
    count + ' hands · ' + (physicsMs / Math.max(1, frames)).toFixed(3) + ' ms physics',
    ...stageCast.cast.map(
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
  frames = detections = trackingMs = physicsMs = 0
}
const preview = [
  [-2.76, 3.38],
  [-1.46, 3.82],
  [0, 4.06],
  [1.48, 3.82],
  [2.72, 3.38],
]
const neutral = preview.map(([x, y]) => ({ x: x / 3, y: y / 3 }))

function defaults(index) {
  const character = defaultCharacter(index)
  return {
    index,
    parts: null,
    name: index ? 'B' : 'A',
    guitar: new Guitar(),
    character,
    animation: new Timeline(character),
    savedAnimations: new Map(),
    assist: 'Manual',
    folkState: null,
    duoMotion: new DuoMotionGate(),
    greeting: new GreetingGate(),
    soloResponse: new SoloResponseGate(),
    mobileDance: new MobileDanceGate(),
    popState: null,
    action: '',
    started: -Infinity,
    specialtyStarted: null,
    specialtyTime: null,
    jesterInteraction: createJesterInteraction(),
    recognize: false,
    gesture: '',
    physics: settings(),
    preset: 'Auto',
    sensitivity: 1.2,
    smoothing: 35,
    mapping: fingers.map((_, i) => i),
    dots: neutral.slice(),
    target: neutral.slice(),
    bar: { x: 0, y: 0, angle: 0 },
    barTarget: { x: 0, y: 0, angle: 0 },
    silkenThreads: false,
    dynamics: new Springs(),
  }
}
const players = [0, 1].map((index) => ({ ...defaults(index), hand: new Hand() }))
const coarsePointer = matchMedia('(pointer: coarse)')
const readPhone = () => phoneProfile(screen.width, screen.height, coarsePointer.matches)
const stageCast = new StageCast(players, readPhone())
const selected = () => stageCast.selected
let voice, voiceTarget
function setPlayerCharacter(player, character) {
  voice?.stop()
  if (player.character !== character || player.animation.sequence.character !== character)
    resetJesterInteraction(player.jesterInteraction)
  if (player.animation.sequence.character !== character) {
    player.animation.live()
    player.savedAnimations.set(player.animation.sequence.character, player.animation)
    player.animation = player.savedAnimations.get(character) || new Timeline(character)
  }
  if (player.character !== character || player.animation.sequence.character !== character) {
    player.specialtyStarted = player.specialtyTime = null
  }
  player.character = character
}
function clearHands(preserveGreeting = false) {
  for (const p of players) {
    p.hand = new Hand()
    p.frame = null
    p.guitar.resetInput()
    p.guitar.lastHit = -Infinity
    p.folkState = null
    p.duoMotion = new DuoMotionGate()
    if (!preserveGreeting) p.greeting = new GreetingGate()
    p.soloResponse = new SoloResponseGate()
    p.mobileDance = new MobileDanceGate()
    p.popState = null
    p.gesture = p.action = ''
    p.started = -Infinity
    p.specialtyStarted = p.specialtyTime = null
    resetJesterInteraction(p.jesterInteraction)
    p.dynamics = new Springs()
  }
  duoCollisionState.lastClack = -Infinity
  duoCollisionState.slip = 0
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
function stageFloorY(h) {
  if ($('#floor').checked) return h * (session ? 0.04 : 0.12)
  return session ? clamp(h * 0.025, 8, 16) : h * 0.095
}
function triggerFoley(character, impact) {
  if (!impact || !foley?.checked || $('#mute').checked || stageCast.mode === 'Music') return
  const folk = character === 'Kathputli' || character === 'Folk Dancer'
  audio.playFoley(impact.kind, impact.strength, folk)
}
const crossbarPivotLift = 2.92
for (const player of players) {
  const bar = document.createElement('button')
  bar.type = 'button'
  bar.className = 'crossbar'
  let drag = null
  bar.onpointerdown = (e) => {
    if (session || player.animation.active) return
    if (foley?.checked && !$('#mute').checked && stageCast.mode !== 'Music') void soundOn()
    const rect = bar.getBoundingClientRect()
    const localX = rect.width > 0 ? (e.clientX - rect.left) / rect.width - 0.5 : 0
    drag = {
      tiltMode: e.shiftKey || Math.abs(localX) > 0.3,
      sideSign: localX >= 0 ? 1 : -1,
      startX: e.clientX,
      startY: e.clientY,
      ox: player.barTarget.x,
      oy: player.barTarget.y,
      oa: player.barTarget.angle,
    }
    bar.setPointerCapture(e.pointerId)
  }
  bar.onpointermove = (e) => {
    if (!drag || !bar.hasPointerCapture(e.pointerId) || session || player.animation.active) return
    const w = Math.max(1, stage.clientWidth),
      h = Math.max(1, stage.clientHeight)
    const dx = e.clientX - drag.startX
    const dy = drag.startY - e.clientY
    if (drag.tiltMode || e.shiftKey) {
      player.barTarget.angle = clamp(drag.oa + (dy * drag.sideSign * 0.012 - dx * 0.006), -0.78, 0.78)
      player.barTarget.y = clamp(drag.oy + (dy / h) * 0.45, -0.46, 0.34)
    } else {
      player.barTarget.x = clamp(drag.ox + dx / w, -0.46, 0.46)
      player.barTarget.y = clamp(drag.oy + dy / h, -0.46, 0.36)
    }
    schedule()
  }
  bar.onpointerup = bar.onpointercancel = () => {
    drag = null
  }
  bar.ondblclick = () => {
    if (session || player.animation.active) return
    player.barTarget = { x: 0, y: 0, angle: 0 }
    schedule()
  }
  bar.onwheel = (e) => {
    if (session || player.animation.active) return
    e.preventDefault()
    player.barTarget.angle = clamp(player.barTarget.angle - Math.sign(e.deltaY) * 0.08, -0.78, 0.78)
    schedule()
  }
  bar.onkeydown = (e) => {
    if (session || player.animation.active) return
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (!delta) return
    e.preventDefault()
    if (foley?.checked && !$('#mute').checked && stageCast.mode !== 'Music') void soundOn()
    if (e.shiftKey && delta[0]) {
      player.barTarget.angle = clamp(player.barTarget.angle - delta[0] * 0.1, -0.78, 0.78)
    } else {
      player.barTarget.x = clamp(player.barTarget.x + delta[0] * 0.035, -0.46, 0.46)
      player.barTarget.y = clamp(player.barTarget.y + delta[1] * 0.035, -0.46, 0.36)
    }
    schedule()
  }
  $('#markers').append(bar)
  player.crossbar = bar
}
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
      if (session || player.animation.active) return
      const w = stage.clientWidth,
        h = stage.clientHeight
      const frame = previewFrame(player, w, h)
      const cx = clamp(x, 22, w - 22) - frame.x
      const cy = clamp(y, 22, h - 22) - (frame.y + crossbarPivotLift * frame.scale)
      const a = -(player.bar?.angle || 0)
      const cos = Math.cos(a),
        sin = Math.sin(a)
      const rx = cx * cos - cy * sin
      const ry = cx * sin + cy * cos + crossbarPivotLift * frame.scale
      player.target[i] = {
        x: rx / (frame.scale * 3),
        y: ry / (frame.scale * 3),
      }
      sampleGuitar(time)
      schedule()
    }
    button.onpointerdown = (e) => {
      if (player.character === 'Guitarist') soundOn()
      else if (foley?.checked && !$('#mute').checked && stageCast.mode !== 'Music') void soundOn()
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
      if (player.character === 'Guitarist') {
        soundOn()
        sampleGuitar(e.timeStamp)
      }
      const frame = previewFrame(player, stage.clientWidth, stage.clientHeight)
      const current = frame.markers[i]
      moveTo(current.x + delta[0] * 12, current.y + delta[1] * 12, e.timeStamp)
    }
    $('#markers').append(button)
    const curve = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    curve.setAttribute('stroke', colors[i])
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    line.setAttribute('stroke', 'transparent')
    const pin = document.createElementNS(line.namespaceURI, 'circle')
    pin.setAttribute('fill', colors[i])
    pin.setAttribute('stroke', 'none')
    $('#threads').append(curve, line, pin)
    return { button, curve, line, pin }
  })

function previewFrame(player, w, h, floorY = stageFloorY(h)) {
  const compact = w < 580 || stageCast.duo
  const scale = Math.min(w / (stageCast.duo ? 13.3 : 6.6), h / (compact ? 10.4 : 9))
  const baseX = stageCast.duo ? w * (player.index ? 0.75 : 0.25) : w / 2 + (compact ? 0 : scale * 0.23),
    baseY = h * (compact ? 0.463 : 0.5)
  const bar = player.bar || { x: 0, y: 0, angle: 0 }
  const x = clamp(baseX + bar.x * w, scale * 1.35, w - scale * 1.35)
  const minFloorRoot = floorY + scale * 1.65
  const rawY = baseY + bar.y * h
  const standingRoot = floorY + scale * 2.62
  const crouch = rawY < standingRoot ? clamp((standingRoot - rawY) / (scale * 0.97), 0, 1) : 0
  const y = clamp(rawY, minFloorRoot, h - scale * 3.2)
  const pivotY = y + crossbarPivotLift * scale
  const cos = Math.cos(bar.angle),
    sin = Math.sin(bar.angle)
  const markers = player.dots.map((pt) => {
    const lx = pt.x * scale * 3
    const ly = pt.y * scale * 3 - crossbarPivotLift * scale
    return {
      x: x + lx * cos - ly * sin,
      y: pivotY + lx * sin + ly * cos,
    }
  })
  return {
    x,
    y,
    scale,
    angle: Math.sin(bar.angle) * 0.35,
    barAngle: bar.angle,
    side: 1,
    floorY,
    crouch,
    markers,
  }
}
function schedule() {
  if (!animation) animation = requestAnimationFrame(draw)
}
function updateStroke(player, now) {
  if (player.character !== 'Guitarist') return
  const elapsed = now - player.guitar.lastHit
  player.stroke =
    elapsed >= 0 && elapsed < 250
      ? -0.45 * player.guitar.velocity * Math.sin((elapsed * Math.PI) / 125)
      : 0
  if (elapsed < 460) schedule()
}
function prepare(p, w, h, now, beatMs, popActive, popElapsed) {
  const { hand, mapping, sensitivity } = p
  p.now = now
  p.jesterLive = false
  let { dynamics } = p
  const state = p.animation
  if (state.active && state.sequence.keyframes.length) {
    p.folkState = null
    p.popState = null
    p.wasAuthored = true
    p.specialtyStarted = p.specialtyTime = null
    resetJesterInteraction(p.jesterInteraction)
    state.advance(now)
    const pose = sampleSequence(state.sequence, state.playheadMs, w, h)
    p.preview = !session
    p.alpha = 1
    p.frame = pose.frame
    p.motion = pose.motion
    p.silkenThreads = false
    dynamics.clearKinematic()
    dynamics.kinematicOnly = true
    Object.assign(dynamics, pose.secondary)
    p.toward =
      stageCast.duo && players[1 - p.index].frame
        ? Math.sign(players[1 - p.index].frame.x - p.frame.x) * p.frame.side
        : 1
    updateStroke(p, now)
    if (state.playing) schedule()
    return
  }
  if (p.wasAuthored) {
    p.wasAuthored = false
    p.dynamics = dynamics = new Springs()
  }
  p.preview = !session
  p.silkenThreads = !!silken?.checked
  dynamics.kinematicOnly = false
  const floorY = stageFloorY(h)
  const useAuto = p.preset === 'Auto'
  let physical = useAuto ? characterMotionSettings(p.character) : p.physics
  let motion
  if (session) {
    p.alpha = hand.neutral ? hand.opacity(now) : 0
    if (!p.alpha) {
      p.folkState = null
      resetJesterInteraction(p.jesterInteraction)
      if (p.frame) {
        p.frame = null
        p.dynamics = new Springs()
      }
      return
    }
    if (!p.frame) p.visibleSince = now
    p.alpha *= clamp((now - p.visibleSince + 10) / 120, 0, 1)
    const projected = project(hand.pose, video.videoWidth, video.videoHeight, w, h, mirror.checked)
    const tracked = hand.tracking && !hand.recovering
    if (useAuto) {
      dynamics.autoMotion.update(hand.pose, hand.neutralOrientation, now, tracked)
      physical = characterMotionSettings(p.character, dynamics.autoMotion.amount)
    }
    // Placement follows absolute screen roll; physical floor plants feet and
    // buckles knees instead of shrinking the puppet at the lower stage.
    const depth = dynamics.hangDepth(projected.angle, now, tracked)
    p.frame = groundedHangFrame(projected, w, h, depth, floorY)
    if (!hand.tracking || hand.recovering) dynamics.resetSuspension()
    motion = controls(hand.pose.local, hand.neutral, mapping, sensitivity)
    schedule()
  } else {
    p.alpha = 1
    const dt = dynamics.last === null ? 1000 / 60 : clamp(now - dynamics.last, 0, 66.7)
    const t = 1 - Math.exp(-dt / (4 + p.smoothing * 0.85))
    p.dots = p.dots.map((pt, i) => {
      const dx = p.target[i].x - pt.x,
        dy = p.target[i].y - pt.y
      if (Math.hypot(dx, dy) < 0.001) return p.target[i]
      schedule()
      return { x: pt.x + dx * t, y: pt.y + dy * t }
    })
    const barDx = p.barTarget.x - p.bar.x,
      barDy = p.barTarget.y - p.bar.y,
      barDa = p.barTarget.angle - p.bar.angle
    if (Math.hypot(barDx, barDy, barDa) > 0.001) {
      const barT = 1 - Math.exp(-dt / 26)
      p.bar = {
        x: p.bar.x + barDx * barT,
        y: p.bar.y + barDy * barT,
        angle: p.bar.angle + barDa * barT,
      }
      schedule()
    } else {
      p.bar = { ...p.barTarget }
    }
    p.frame = previewFrame(p, w, h, floorY)
    motion = controls(p.dots, neutral, mapping, sensitivity)
  }
  updateStroke(p, now)
  const began = metrics.hidden ? 0 : performance.now()
  p.motion = dynamics.advance(motion, p.frame, now, physical, characters[p.character]?.speed || 1, {
    pitch: session ? hand.pose?.pitch : null,
    neutralPitch: session ? hand.neutralOrientation?.pitch : 0,
    floorY,
    character: p.character,
  })
  dynamics.activeMapping = mapping
  dynamics.activeConfig = physical
  if (dynamics.impactEvent) triggerFoley(p.character, dynamics.impactEvent)
  if (!metrics.hidden) physicsMs += performance.now() - began
  const other = players[1 - p.index]
  p.toward = stageCast.duo && other.frame ? Math.sign(other.frame.x - p.frame.x) * p.frame.side : 1
  if (
    perform(p, now, {
      duo: stageCast.duo,
      tracked: liveTracked(p, now),
      motionActive: p.duoMotion.active(now),
      phoneSolo: stageCast.phone && stageCast.mode === 'Solo',
      popActive,
      popBeatMs: popElapsed,
      popPeriodMs: popBeatMs,
      beatMs,
      stageWidth: w,
      stageHeight: h,
    })
  )
    schedule()
  if (p.character === 'Jester') {
    if (session && stageCast.mode === 'Circus' && hand.neutral) {
      p.jesterLive = true
      const pose = poseRig(p.motion, p.preview, dynamics)
      if (
        updateJesterInteraction(
          p.jesterInteraction,
          now,
          hand.pose.local,
          hand.neutral,
          mapping,
          jesterHands(pose),
          hand.tracking && !hand.recovering && !(p.recognize && p.gesture),
        )
      )
        schedule()
      if (p.jesterInteraction.balls.some((ball) => ball.flight)) schedule()
    } else resetJesterInteraction(p.jesterInteraction)
  }
  if (dynamics.moving) schedule()
}
function liveTracked(player, now) {
  const { hand } = player
  return !!session && hand.tracking && !!hand.neutral && !hand.recovering && hand.opacity(now) > 0
}
const handFocusCanvas = $('#hand-focus-camera')
const handFocusToggle = $('#hand-focus')
let focusContext = null
let lastFocusDraw = -Infinity
function handFocusRegions(width, height, now = performance.now()) {
  if (!handFocusToggle.checked) return null
  const regions = []
  if (!session || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return regions
  for (const p of stageCast.cast) {
    if (!liveTracked(p, now) || now - p.hand.lastSeen > Math.min(p.hand.visibilityHold, 320)) continue
    const projected = project(
      p.hand.pose,
      video.videoWidth,
      video.videoHeight,
      width,
      height,
      mirror.checked,
    )
    const region = handFocusRegion(projected, width, height)
    if (region) regions.push(region)
  }
  return regions
}
handFocusToggle.onchange = () => {
  if (handFocusToggle.checked) {
    focusContext ??= handFocusCanvas.getContext('2d', { alpha: false })
    if (!focusContext) {
      handFocusToggle.checked = false
      message('Hand focus is unavailable in this browser.')
    }
  }
  lastFocusDraw = -Infinity
  if (handFocusToggle.checked && session && focusContext) {
    // Cover the camera synchronously on enable/start/switch. Keep the actual
    // video playing for inference, without showing a raw startup frame.
    focusContext.fillStyle = '#22242d'
    focusContext.fillRect(0, 0, handFocusCanvas.width, handFocusCanvas.height)
    handFocusCanvas.hidden = false
  } else handFocusCanvas.hidden = true
  schedule()
}
function drawFocus(now, width, height) {
  if (!session || !handFocusToggle.checked || !focusContext) {
    handFocusCanvas.hidden = true
    return
  }
  const w = Math.max(2, Math.round(width)),
    h = Math.max(2, Math.round(height))
  const resized = handFocusCanvas.width !== w || handFocusCanvas.height !== h
  if (resized) {
    handFocusCanvas.width = w
    handFocusCanvas.height = h
  }
  if (resized || handFocusCanvas.hidden || now - lastFocusDraw >= 33) {
    drawHandFocus(focusContext, video, w, h, mirror.checked, handFocusRegions(w, h, now) || [])
    handFocusCanvas.hidden = false
    lastFocusDraw = now
  }
  schedule()
}
function draw(now) {
  animation = 0
  if (!render || camera.disabled) return
  const w = stage.clientWidth,
    h = stage.clientHeight
  if (!w || !h) return
  drawFocus(now, w, h)
  const beatMs = stageCast.duo ? folkClock.sample(now) : null
  audio.autoBacking(
    !document.hidden &&
      !$('#mute').checked &&
      stageCast.duo &&
      stageCast.cast.every((p) => autoDanceEligible(p, { duo: true, tracked: liveTracked(p, now) })),
    beatMs,
  )
  const popActive =
    !document.hidden &&
    stageCast.phone &&
    stageCast.mode === 'Solo' &&
    liveTracked(selected(), now) &&
    !selected().animation.active &&
    !selected().action &&
    selected().mobileDance.active(now)
  const popElapsed = popActive ? popClock.sample(now) : 0
  if (popActive && !$('#mute').checked) soloPop.update(audio.ctx, audio.output, popElapsed)
  else soloPop.stop()
  if (!popActive) popClock.reset()
  for (const p of stageCast.cast) prepare(p, w, h, now, beatMs, popActive, popElapsed)
  if (stageCast.duo) {
    const duoImpact = resolveDuoCollision(players[0], players[1], now, duoCollisionState)
    if (duoImpact) {
      triggerFoley('Kathputli', duoImpact)
      schedule()
    }
    if (Math.abs(duoCollisionState.slip) > 0.004) schedule()
  }
  render(w, h, stageCast.cast, $('#warm').checked, quality.performance(now, $('#quality').value))
  const response =
    stageCast.mode === 'Solo'
      ? popActive
        ? 'Dance'
        : { Wave: 'Hi', Shake: 'No', Nod: 'Yes' }[selected().action]
      : ''
  if (status.dataset.response !== (response || '')) status.dataset.response = response || ''
  recording?.capture(now)
  if (recording) schedule()
  for (const p of stageCast.cast) drawStrings(p, h)
  frames++
  const label = stageCast.cast
    .filter((p) => p.character === 'Guitarist')
    .map((p) => p.name + ' · ' + (now - p.guitar.lastHit < 450 ? p.guitar.lastEvent : p.guitar.chord))
    .join('    ')
  if ($('#note').textContent !== label) $('#note').textContent = label
  if ($('#note').hidden !== !label) $('#note').hidden = !label
  $('#note').classList.toggle(
    'playing',
    stageCast.cast.some((p) => now - p.guitar.lastHit < 230),
  )
  updateAnimationUI()
}
function drawStrings(player, h) {
  const { handles, crossbar, frame, ends, mapping, alpha, dynamics, animation } = player
  const size = session
    ? clamp((frame?.scale || 0) * 0.34, 9, 20)
    : clamp((frame?.scale || 0) * 0.3, stageCast.duo ? 12 : 16, 34)
  if (crossbar) {
    const showBar =
      !session &&
      !animation.active &&
      stageCast.cast.includes(player) &&
      $('#showMarkers').checked &&
      alpha > 0 &&
      frame
    crossbar.hidden = !showBar
    if (showBar) {
      const minMarkerY = Math.min(...frame.markers.map((m) => m.y))
      const barY = Math.min(frame.y + crossbarPivotLift * frame.scale, minMarkerY - 39)
      crossbar.style.opacity = alpha
      crossbar.style.width = clamp(frame.scale * 3.85, 64, 210) + 'px'
      crossbar.style.left = frame.x + 'px'
      crossbar.style.top = h - barY + 'px'
      crossbar.style.setProperty('--bar-angle', -(frame.barAngle || 0) + 'rad')
    }
  }
  handles.forEach(({ button, curve, line, pin }, i) => {
    button.style.opacity = alpha
    const threadAlpha = alpha * (frame?.fit ?? 1)
    curve.style.opacity = line.style.opacity = pin.style.opacity = threadAlpha
    if (!alpha || !frame || !ends) return
    button.style.setProperty('--size', size + 'px')
    const width = clamp(size * 0.084, 1.55, 2.65)
    curve.style.strokeWidth = width
    line.style.strokeWidth = width
    const { x, y } = frame.markers[i],
      end = ends[mapping[i]]
    button.style.left = x + 'px'
    button.style.top = h - y + 'px'
    line.setAttribute('x1', x)
    line.setAttribute('y1', h - y)
    line.setAttribute('x2', end.x)
    line.setAttribute('y2', h - end.y)
    const verletPath = !animation.active && dynamics?.threads?.svgPath(i, h)
    curve.setAttribute('d', verletPath || `M${x},${h - y} L${end.x},${h - end.y}`)
    pin.setAttribute('cx', end.x)
    pin.setAttribute('cy', h - end.y)
    pin.setAttribute('r', size * 0.145)
  })
}

let renderedSequence = null
let renderedSelection = -2
function renderKeyframes(state) {
  const list = $('#keyframes')
  list.replaceChildren()
  state.sequence.keyframes.forEach((frame, index) => {
    const item = document.createElement('li')
    const button = document.createElement('button')
    const time = keyframeTime(state.sequence, index)
    const label = `Pose ${index + 1} at ${(time / 1000).toFixed(1)} seconds`
    button.type = 'button'
    button.textContent = `Pose ${index + 1}`
    button.title = label
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-pressed', String(index === state.selectedIndex))
    button.onclick = () => {
      state.select(index)
      animationStatus(label + ' selected.')
      updateAnimationUI()
      schedule()
    }
    item.append(button)
    list.append(item)
  })
  renderedSequence = state.sequence
  renderedSelection = state.selectedIndex
}
function updateMotionStyleUI() {
  const active = selected()
  const automatic = active.preset === 'Auto'
  const liveDoll = automatic && !!session
  const label = liveDoll ? active.dynamics.autoMotion.label : 'Classic Wooden Marionette'
  const status = $('#motion-style-status')
  const specialized = ['Guitarist', 'Jester', 'Robot'].includes(active.character)
  const text = automatic
    ? (specialized ? 'Auto hanging: ' : 'Auto: ') + label
    : 'Manual: ' + active.preset
  if (status.textContent !== text) status.textContent = text
  if (automatic) {
    const config = characterMotionSettings(
      active.character,
      liveDoll ? active.dynamics.autoMotion.amount : 0,
    )
    for (const key in ranges) {
      const input = $('#' + key)
      const value = String(Math.round(config[key]))
      if (input.value !== value) slider(input, Number(value))
    }
  }
}
function updateAnimationUI() {
  updateMotionStyleUI()
  const player = selected()
  const state = player.animation
  const sequence = state.sequence
  const total = sequenceDuration(sequence)
  const playhead = $('#playhead')
  const durationInput = $('#pose-duration')
  if (renderedSequence !== sequence || renderedSelection !== state.selectedIndex) renderKeyframes(state)
  $('#animation-empty').hidden = sequence.keyframes.length > 0
  if (playhead.max !== String(total)) playhead.max = String(total)
  const time = Math.max(0, Math.min(total, state.playheadMs))
  if (playhead.value !== String(Math.round(time))) playhead.value = String(Math.round(time))
  $('#playhead-label').textContent = (time / 1000).toFixed(1) + ' s'
  playhead.disabled = sequence.keyframes.length < 2
  if (document.activeElement !== durationInput) {
    const duration =
      state.selectedIndex >= 0
        ? sequence.keyframes[state.selectedIndex].durationMs
        : state.defaultDurationMs
    durationInput.value = String(duration)
  }
  $('#play-animation').disabled = sequence.keyframes.length < 2
  $('#play-animation').textContent = state.playing ? 'Pause' : 'Play'
  $('#live-controls').disabled = !state.active
  updateSpecialtyUI()
  updateVoiceUI()
  $('#capture-pose').disabled = !player.frame || (!!session && !player.hand.tracking && !state.active)
  $('#pose-duration').disabled = !sequence.keyframes.length && !!session && !player.hand.tracking
  $('#delete-pose').disabled = state.selectedIndex < 0
  $('#clear-animation').disabled = !sequence.keyframes.length
  $('#undo-animation').disabled = !state.canUndo
  $('#redo-animation').disabled = !state.canRedo
  $('#save-sequence').disabled = !sequence.keyframes.length
  for (const actor of players) {
    if (actor.crossbar) actor.crossbar.disabled = !!session || actor.animation.active
    actor.handles.forEach(({ button }) => {
      button.disabled = !!session || actor.animation.active
    })
  }
}
function animationStatus(text) {
  $('#animation-status').textContent = text
}
$('#capture-pose').onclick = () => {
  const player = selected()
  const state = player.animation
  try {
    const duration = Number($('#pose-duration').value)
    state.capture(player, stage.clientWidth, stage.clientHeight, duration)
    schedule()
    animationStatus(
      `Pose ${state.sequence.keyframes.length} captured. Move the puppet and capture another.`,
    )
    updateAnimationUI()
  } catch (error) {
    animationStatus(error instanceof Error ? error.message : 'Could not capture this pose.')
  }
}
$('#pose-duration').onchange = () => {
  const player = selected()
  const state = player.animation
  try {
    state.setDuration(Number($('#pose-duration').value))
    schedule()
    animationStatus('Transition length updated.')
    updateAnimationUI()
  } catch (error) {
    animationStatus(error instanceof Error ? error.message : 'Invalid transition length.')
    updateAnimationUI()
  }
}
$('#playhead').oninput = (event) => {
  const state = selected().animation
  state.seek(Number(event.target.value))
  updateAnimationUI()
  schedule()
}
$('#play-animation').onclick = () => {
  const state = selected().animation
  state.togglePlayback(performance.now())
  updateAnimationUI()
  schedule()
}
$('#live-controls').onclick = () => {
  const state = selected().animation
  state.live()
  updateAnimationUI()
  schedule()
}
$('#delete-pose').onclick = () => {
  const player = selected()
  const state = player.animation
  if (!state.deleteSelected()) return
  updateAnimationUI()
  schedule()
  animationStatus(state.sequence.keyframes.length ? 'Pose deleted.' : 'All poses deleted.')
}
$('#clear-animation').onclick = () => {
  selected().animation.clear()
  updateAnimationUI()
  schedule()
  animationStatus('Sequence cleared. Undo is available.')
}
$('#undo-animation').onclick = () => {
  if (selected().animation.undo()) {
    updateAnimationUI()
    schedule()
  }
}
$('#redo-animation').onclick = () => {
  if (selected().animation.redo()) {
    updateAnimationUI()
    schedule()
  }
}
$('#save-sequence').onclick = () => {
  const sequence = selected().animation.sequence
  if (!sequence.keyframes.length) return
  if (sequenceUrl) URL.revokeObjectURL(sequenceUrl)
  sequenceUrl = URL.createObjectURL(
    new Blob([JSON.stringify(sequence, null, 2)], { type: 'application/json' }),
  )
  const slug =
    sequence.character
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'animation'
  const link = $('#download-sequence')
  link.href = sequenceUrl
  link.download = `puppet-studio-${slug}.json`
  link.hidden = false
  animationStatus('Sequence ready. Download the JSON file to save it locally.')
}
$('#load-sequence-button').onclick = () => {
  const input = $('#load-sequence')
  input.value = ''
  input.click()
}
$('#load-sequence').onchange = async (event) => {
  const file = event.target.files[0]
  if (!file) return
  try {
    if (file.size > 1024 * 1024) throw new Error('Sequence files must be smaller than 1 MiB.')
    const sequence = parseSequence(await file.text())
    if (!releasedCharacter(sequence.character))
      throw new Error('This sequence uses a character not released in this version.')
    if (!stageCast.allowsCharacter(sequence.character))
      throw new Error(
        `This mode uses ${stageCast.selected.character}. Switch to the matching character's mode or performer to load this sequence.`,
      )
    const player = selected()
    const state = player.animation
    state.load(sequence)
    animationStatus('Sequence loaded. Select a pose or press Play.')
    refresh()
  } catch (error) {
    animationStatus(error instanceof Error ? error.message : 'Could not load this sequence.')
  } finally {
    event.target.value = ''
  }
}

function setVolume() {
  slider($('#volume'), +$('#volume').value)
  audio.volume($('#mute').checked ? 0 : $('#volume').value / 100)
}
async function soundOn() {
  try {
    const enabling = audio.enable()
    setVolume()
    if (!(await enabling)) return false
    if (stageCast.phone && stageCast.mode === 'Solo') soloPop.prepare(audio.ctx)
    return true
  } catch {
    stopAudio()
    message('Audio unavailable. Allow sound in the browser and tap Music, Duo or a finger marker.')
    return false
  }
}
function play(p, event) {
  if (!event) return
  if (p.dynamics?.secondary) {
    const chordBrush = event.pitches.length >= 3
    const strIdx = chordBrush ? 0 : clamp(Math.round(((event.pitches[0] ?? 60) - 45) / 6), 1, 4)
    p.dynamics.secondary.pluckString(strIdx, event.velocity)
  }
  if (p === selected()) $('#chord').value = p.guitar.chord
  if (!audio.play(event) && !$('#mute').checked) message('Tap Music or a finger marker to enable sound.')
  schedule()
}
function readGuitar(p, local, neutral, now, orientation) {
  if (p.animation.active) {
    p.guitar.resetInput()
    return
  }
  const chord = p.guitar.chord
  play(p, p.guitar.read(local, neutral, now, orientation))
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
  g.resetInput()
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
for (const name in characters) if (releasedCharacter(name)) $('#character').add(new Option(name, name))
const autoDanceOption = new Option('Auto dance', 'Auto dance')
$('#assist').add(autoDanceOption)
$('#assist').onchange = (e) => {
  selected().folkState = null
  selected().assist = e.target.value
  refresh()
}
$('#recognize').onchange = (e) => {
  selected().recognize = e.target.checked
  selected().gesture = ''
}
function updateSpecialtyUI() {
  const player = selected()
  const button = $('#specialty')
  button.hidden = stageCast.mode === 'Music' || !['Jester', 'Robot'].includes(player.character)
  button.disabled = player.animation.active || (player.character === 'Jester' && !!session)
  const liveJester = stageCast.mode === 'Circus' && player.character === 'Jester'
  $('#jester-guide').hidden = !liveJester
  const cueStatus = $('#jester-status')
  cueStatus.hidden = !liveJester || !session
  const interaction = player.jesterInteraction
  const cueText =
    interaction.lastSide === null
      ? 'Ready for a finger toss.'
      : interaction.balls.some((ball) => ball.flight)
        ? (interaction.lastSide === -1 ? 'Left' : 'Right') + ' hand tossed.'
        : 'Caught. Return fingers to neutral for the next toss.'
  if (cueStatus.textContent !== cueText) cueStatus.textContent = cueText
  const active = player.specialtyStarted !== null
  button.setAttribute('aria-pressed', String(active))
  button.textContent =
    player.character === 'Jester'
      ? session
        ? 'Finger-controlled juggling'
        : active
          ? 'Stop demo'
          : 'Juggle demo'
      : active
        ? 'Stop robot dance'
        : 'Robot dance'
}
$('#specialty').onclick = () => {
  const player = selected()
  if (
    player.animation.active ||
    stageCast.mode === 'Music' ||
    (player.character === 'Jester' && session) ||
    !['Jester', 'Robot'].includes(player.character)
  )
    return
  player.specialtyStarted = player.specialtyStarted === null ? performance.now() : null
  player.specialtyTime = null
  updateSpecialtyUI()
  schedule()
}
function act(p, name, now) {
  cue(p, name, now)
  schedule()
}
for (const b of $('#cues').children) b.onclick = () => act(selected(), b.textContent, performance.now())
const voiceButton = $('#voice-cue')
const voiceStatus = $('#voice-status')
let voiceMessage = 'Checking local voice support.'
function voiceIneligibleReason() {
  return voiceBlockReason({
    hidden: document.hidden,
    graphicsReady: !!render && !camera.disabled,
    recording: !!recording,
    mode: stageCast.mode,
    hasFrame: stageCast.cast.includes(selected()) && !!selected().frame,
    authored: selected().animation.active,
  })
}
function voiceEligible() {
  return !voiceIneligibleReason()
}
function updateVoiceUI() {
  if (!voice) return
  if (voice.state === 'listening' && (!voiceEligible() || voiceTarget !== selected())) voice.stop()
  const labels = {
    checking: 'Checking voice…',
    setup: 'Enable offline English',
    installing: 'Preparing English…',
    ready: 'Voice cue (English)',
    listening: 'Stop listening',
    unsupported: 'Voice unavailable',
  }
  if (voiceButton.textContent !== labels[voice.state]) voiceButton.textContent = labels[voice.state]
  const reason = voiceIneligibleReason()
  const available = ['setup', 'ready'].includes(voice.state)
  voiceButton.disabled = voice.state !== 'listening' && (!!reason || !available)
  const message = available && reason ? reason : voiceMessage
  if (voiceStatus.textContent !== message) voiceStatus.textContent = message
}
const localRecognition = [window.SpeechRecognition, window.webkitSpeechRecognition].find(
  (Type) =>
    typeof Type === 'function' &&
    'processLocally' in Type.prototype &&
    typeof Type.available === 'function' &&
    typeof Type.install === 'function',
)
voice = createVoiceController({
  Recognition: localRecognition,
  eligible: voiceEligible,
  onStatus: (_state, message) => {
    voiceMessage = message
    updateVoiceUI()
  },
  onCommand: (name) => {
    if (voiceTarget === selected() && voiceEligible()) act(voiceTarget, name, performance.now())
  },
})
voiceButton.onclick = () => {
  if (voice.state === 'listening') voice.stop()
  else if (voice.state === 'setup') void voice.install()
  else if (voice.state === 'ready' && voiceEligible()) {
    voiceTarget = selected()
    voice.listen()
  }
}
void voice.check()
$('#sync').onclick = () => {
  const assist = players.every((p) => p.assist === 'Dance') ? 'Manual' : 'Dance'
  if (!session && assist === 'Dance') folkClock.reset()
  for (const p of players) {
    p.assist = assist
    p.folkState = null
  }
  refresh()
}
for (const id of ['warm', 'floor', 'curtains']) $('#' + id).onchange = refresh
const preset = $('#preset')
preset.add(new Option('Auto', 'Auto'))
for (const name in presets) preset.add(new Option(name, name))
preset.add(new Option('Custom', 'Custom'))
preset.lastChild.disabled = true
preset.lastChild.hidden = true
preset.onchange = () => {
  const p = selected()
  p.preset = preset.value
  p.physics = settings(p.preset)
  p.dynamics.autoMotion = new AutoMotionStyle()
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
    if (selected().preset === 'Auto') return
    selected().physics[key] = +e.target.value
    selected().preset = 'Custom'
    refresh()
  }
}
function slider(input, value, suffix = '%') {
  input.value = value
  input.nextElementSibling.value = value + suffix
}
const portraitTools = matchMedia('(max-width: 880px) and (orientation: portrait)')
const stageTools = $('#stage-tools')
const stageToolsParent = stageTools.parentElement
const stageToolsNext = stageTools.nextSibling
function updateStageToolsPlacement() {
  const holder = $('#mobile-stage-tools')
  if (!holder) return
  const external = portraitTools.matches && !stage.classList.contains('expanded')
  const parent = external ? holder : stageToolsParent
  if (stageTools.parentElement !== parent) {
    const focused = stageTools.contains(document.activeElement) ? document.activeElement : null
    if (external) {
      holder.hidden = false
      holder.append(stageTools)
    } else stageToolsParent.insertBefore(stageTools, stageToolsNext)
    focused?.focus({ preventScroll: true })
  }
  holder.hidden = !external
}
portraitTools.addEventListener('change', updateStageToolsPlacement)
function updateModeGuides() {
  const guide = $('#mode-guide')
  if (guide)
    guide.textContent = {
      Solo: stageCast.phone ? 'Right hand greets. Left hand dances.' : 'Open your palm to say hello.',
      Music: 'Move any finger to play.',
      Duo: 'Raise both hands to dance together.',
    }[stageCast.mode]
  const description = $('#cast-description')
  if (description)
    description.textContent = {
      Solo: stageCast.phone
        ? 'Show your right palm to greet or nod; show your left to dance.'
        : 'Open your palm to say hello, then move your fingers to perform.',
      Music: 'Move any finger in any direction to play a tune.',
      Duo: 'Raise both hands to start a folk dance; move to lead it.',
    }[stageCast.mode]
}
function refresh() {
  updateStageToolsPlacement()
  updateModeGuides()
  const active = selected()
  selects.forEach((select, i) => (select.value = active.mapping[i]))
  for (const p of players) {
    if (p.crossbar) {
      p.crossbar.setAttribute(
        'aria-label',
        p.name +
          ' · Marionette control bar. Drag to swing or lower to the floor; drag ends or Shift+Arrow keys to tilt.',
      )
      p.crossbar.disabled = !!session || p.animation.active
      p.crossbar.hidden =
        !!session || p.animation.active || !stageCast.cast.includes(p) || !$('#showMarkers').checked
    }
    p.handles.forEach(({ button, curve, line, pin }, i) => {
      button.setAttribute(
        'aria-label',
        p.name + ' · ' + fingers[i] + ' controls ' + parts[p.mapping[i]] + '. Use arrow keys to move.',
      )
      button.disabled = !!session || p.animation.active
      button.hidden = !stageCast.cast.includes(p) || !$('#showMarkers').checked
      curve.style.display =
        line.style.display =
        pin.style.display =
          stageCast.cast.includes(p) ? '' : 'none'
    })
  }
  for (const b of $('#modes').children) {
    const allowed = stageCast.allowsMode(b.textContent)
    b.hidden = b.disabled = !allowed
    b.setAttribute('aria-pressed', b.textContent === stageCast.mode)
  }
  for (const b of $('#players').children)
    b.setAttribute('aria-pressed', b === $('#players').children[stageCast.editing])
  $('#players').hidden = !stageCast.duo
  stage.classList.toggle('duo', stageCast.duo)
  stage.classList.toggle('theatre', stageCast.duo)
  video.classList.toggle('mirrored', mirror.checked)
  $('#threads').style.display = strings.checked ? '' : 'none'
  $('#hint').style.visibility = $('#showMarkers').checked ? '' : 'hidden'
  $('#sync').hidden = !stageCast.duo
  $('#sync').textContent = players.every((p) => p.assist === 'Dance') ? 'Stop dance' : 'Dance together'
  $('#character').disabled = true
  $('#character').title = 'Character is fixed for this mode'
  $('#import').hidden = true
  $('#actions').hidden = stageCast.mode === 'Music'
  $('#theatre').hidden = !stageCast.duo
  $('#cast-label').textContent = stageCast.cast.map((p) => p.character).join(' + ')
  $('#character').value = active.character
  autoDanceOption.hidden = autoDanceOption.disabled = !stageCast.duo
  $('#assist').value = active.assist
  $('#recognize').checked = active.recognize
  $('#drapes').hidden = !$('#curtains').checked
  $('#boards').hidden = !$('#floor').checked
  stage.classList.toggle('warm', $('#warm').checked)
  $('#guitar').hidden = active.character !== 'Guitarist'
  $('#guitar-tuning').hidden = active.character !== 'Guitarist'
  $('#chord').value = active.guitar.chord
  $('#autoChord').checked = active.guitar.assisted
  slider($('#strumGain'), active.guitar.sensitivity * 100)
  setVolume()
  preset.lastChild.hidden = active.preset !== 'Custom'
  preset.value = active.preset
  preset.title = active.preset
  for (const key in ranges) {
    const input = $('#' + key)
    input.disabled = active.preset === 'Auto'
    slider(input, active.physics[key])
  }
  slider(sensitivity, active.sensitivity, '×')
  slider(smoothing, active.smoothing)
  updateCalibration()
  updateAnimationUI()
  schedule()
}
function setMode(name, transition = null, unlock = true) {
  if (!stageCast.allowsMode(name)) return
  voice?.stop()
  const { previous, changed, castChanged } = transition || stageCast.switch(name)
  if (changed) {
    folkClock.reset()
    popClock.reset()
    soloPop.stop()
    audio.autoBacking(false)
    for (const p of players) {
      p.folkState = null
      p.duoMotion = new DuoMotionGate()
      p.greeting = new GreetingGate()
      p.soloResponse = new SoloResponseGate()
      p.mobileDance = new MobileDanceGate()
      p.popState = null
      p.specialtyStarted = p.specialtyTime = null
      resetJesterInteraction(p.jesterInteraction)
    }
    if (name !== 'Music') $('#sound').open = false
    if (!stageCast.cast.some((p) => p.character === 'Guitarist') && !$('#backing').checked) stopAudio()
  }
  if (changed && (previous === 'Duo' || name === 'Duo')) {
    const theatre = name === 'Duo'
    for (const id of ['warm', 'floor', 'curtains']) $('#' + id).checked = theatre
    $('#actions').open = false
  }
  if (name === 'Music' && changed) players[0].guitar.resetInput()
  if (
    unlock &&
    (((changed || name === 'Music') && stageCast.cast.some((p) => p.character === 'Guitarist')) ||
      name === 'Duo' ||
      (name === 'Solo' && stageCast.phone))
  )
    soundOn()
  if (!session) status.textContent = 'Camera off'
  if (castChanged) clearHands()
  for (const p of players) setPlayerCharacter(p, p.character)
  refresh()
}
function updateDeviceProfile() {
  const phone = readPhone()
  if (phone === stageCast.phone) return
  const transition = stageCast.setPhone(phone)
  if (transition) {
    if (recording) void stopRecording()
    stopAudio()
    setMode('Music', transition, false)
  } else refresh()
}
window.addEventListener('resize', updateDeviceProfile)
coarsePointer.addEventListener('change', updateDeviceProfile)
for (const b of $('#modes').children) b.onclick = () => setMode(b.textContent)
Array.from($('#players').children).forEach(
  (b, i) =>
    (b.onclick = () => {
      voice?.stop()
      if (stageCast.choose(i)) refresh()
    }),
)
for (const input of [sensitivity, smoothing])
  input.oninput = () => {
    selected()[input.id] = +input.value
    refresh()
  }
for (const input of [strings, silken, $('#showMarkers')]) input.oninput = refresh
$('#reset').onclick = () => {
  voice?.stop()
  stopAudio()
  $('#quality').value = 'Auto'
  $('#volume').value = 65
  $('#mute').checked = false
  silken.checked = false
  foley.checked = true
  handFocusToggle.checked = false
  handFocusToggle.onchange()
  $('#debug').checked = false
  $('#debug').onchange()
  for (const p of players) Object.assign(p, defaults(p.index))
  for (const id of ['warm', 'floor', 'curtains']) $('#' + id).checked = false
  mirrors.user = true
  mirrors.environment = false
  mirror.checked = mirrors[preferred]
  strings.checked = $('#showMarkers').checked = true
  if (stageCast.reset()) clearHands()
  setMode(stageCast.mode)
}
if (!('commandForElement' in HTMLButtonElement.prototype))
  $('#help').onclick = () => $('dialog').showModal()
const expand = $('#expand')
expand.onclick = () => {
  const full = stage.classList.toggle('expanded')
  updateStageToolsPlacement()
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
function setCleanPreview(clean) {
  stage.classList.toggle('clean-preview', clean)
  $('#clean-preview').setAttribute('aria-pressed', String(clean))
  $('#clean-preview').textContent = clean ? 'Edit preview' : 'Clean preview'
}
function resetRecordingControls() {
  updateVoiceUI()
  $('#record-video').disabled = false
  $('#record-video').textContent = 'Record video'
  $('#clean-preview').disabled = false
  if (cleanBeforeRecording !== undefined) setCleanPreview(cleanBeforeRecording)
  cleanBeforeRecording = undefined
}
function recordingError(active, error) {
  if (recording !== active) return
  recording = null
  resetRecordingControls()
  $('#recording-status').textContent = error instanceof Error ? error.message : 'Could not record video.'
}
async function stopRecording() {
  const active = recording
  if (!active) return
  $('#record-video').disabled = true
  try {
    const blob = await active.stop()
    if (recording !== active) return
    recording = null
    resetRecordingControls()
    const nextUrl = URL.createObjectURL(blob)
    if (recordingUrl) URL.revokeObjectURL(recordingUrl)
    recordingUrl = nextUrl
    const link = $('#download-recording')
    link.href = recordingUrl
    link.download =
      'puppet-studio-' +
      new Date().toISOString().replace(/[:.]/g, '-') +
      ((active.mimeType || blob.type).includes('mp4') ? '.mp4' : '.webm')
    link.hidden = false
    $('#recording-status').textContent = 'Video ready. Download it when you are ready.'
  } catch (error) {
    recordingError(active, error)
  }
}
$('#clean-preview').onclick = () => {
  if (!recording) setCleanPreview(!stage.classList.contains('clean-preview'))
}
$('#record-video').onclick = () => {
  if (recording) return stopRecording()
  voice?.stop()
  let audioRecording
  try {
    audioRecording = audio.recording()
    recording = createRecording({
      stage,
      video,
      puppet: $('#overlay canvas'),
      mirrored: () => mirror.checked,
      handFocus: (width, height) => handFocusRegions(width, height),
      theatre: () => ({
        curtains: $('#curtains').checked,
        floor: $('#floor').checked,
        warm: $('#warm').checked,
        live: !!session,
        dark: document.documentElement.dataset.theme === 'dark',
      }),
      audio: audioRecording,
    })
    cleanBeforeRecording = stage.classList.contains('clean-preview')
    setCleanPreview(true)
    $('#clean-preview').disabled = true
    $('#record-video').textContent = 'Stop recording'
    $('#recording-status').textContent =
      'Recording locally. Editing guides are excluded; microphone audio is not recorded.'
    updateVoiceUI()
    const active = recording
    active.start().catch((error) => recordingError(active, error))
    schedule()
  } catch (error) {
    try {
      audioRecording?.release()
    } catch {}
    recording = null
    resetRecordingControls()
    $('#recording-status').textContent =
      error instanceof Error ? error.message : 'Could not start video recording.'
  }
}
calibrate.onclick = () => {
  if (!selected().hand.calibrate()) return
  selected().guitar.resetInput()
  resetJesterInput(selected().jesterInteraction)
  message('Neutral pose saved')
  feedback = setTimeout(() => message(), 1500)
  schedule()
}

const flip = $('#flip')
const cameraSource = $('#camera-source')
let preferred = 'user'
let preferredDeviceId = ''
const mirrors = { user: true, environment: false }
mirror.oninput = () => {
  mirrors[preferred] = mirror.checked
  refresh()
}
cameraSource.onchange = () => {
  if (cameraSource.disabled || !session?.devices) return
  preferredDeviceId = cameraSource.value
  if (!preferredDeviceId || preferredDeviceId === session.id) return
  const previous = session
  disconnect(true)
  start(previous, null, preferredDeviceId, previous.side)
}
$('#panel').onclick = () =>
  $('#panel').setAttribute('aria-expanded', String($('#panel').getAttribute('aria-expanded') !== 'true'))
function disconnect(preserveGreeting = false) {
  soloPop.stop()
  popClock.reset()
  audio.autoBacking(false)
  voice?.stop()
  if (session && recording) void stopRecording()
  cameraSource.disabled = true
  flip.hidden = true
  session?.dispose?.()
  session = null
  handFocusCanvas.hidden = true
  lastFocusDraw = -Infinity
  updateStageToolsPlacement()
  release(video.srcObject)
  video.srcObject = null
  stage.classList.remove('tracked')
  clearHands(preserveGreeting)
}
function stopAudio() {
  soloPop.dispose()
  popClock.reset()
  audio.stop()
  $('#backing').checked = false
}
function stop(error) {
  folkClock.reset()
  if (recording) void stopRecording()
  stopAudio()
  if (error && session) {
    report()
    lastTrackingReport = metrics.textContent
  } else lastTrackingReport = ''
  disconnect()
  trackingInfo.hidden = !lastTrackingReport
  $('#debug').checked = false
  $('#debug').onchange()
  for (const player of players) if (player.assist !== 'Auto dance') player.assist = 'Manual'
  calibrate.disabled = true
  stage.classList.remove('live', 'tracked', 'camera-transition')
  cameraSource.hidden = true
  status.textContent = 'Camera off'
  camera.querySelector('span').textContent = 'Start camera'
  message(error)
  refresh()
}

function onHands(hands, sourceWidth, sourceHeight, processingMs, sampleTime) {
  detections++
  trackingMs += processingMs
  const poses = observations(hands, sourceWidth, sourceHeight)
  rawHands = hands.length
  usableHands = poses.length
  const now = performance.now()
  const matches = assign(
    players.map((p) => p.hand),
    poses,
    now,
    stageCast.duo,
  )
  let count = 0
  for (const player of stageCast.cast) {
    const hand = player.hand
    hand.accept(matches[player.index], now, player.smoothing / 100, sampleTime)
    if (stageCast.duo)
      player.duoMotion.update(
        now,
        hand.tracking && hand.neutral && !hand.recovering && !player.animation.active ? hand.pose : null,
      )
    if (!hand.tracking) {
      player.guitar.resetInput()
      resetJesterInput(player.jesterInteraction)
    }
    if (hand.tracking && hand.neutral) {
      count++
      if (player.character === 'Guitarist')
        readGuitar(player, hand.pose.local, hand.neutral, now, hand.pose)
      if (stageCast.mode !== 'Music' && player.recognize) {
        const recognized = recognize(hand.pose.local, hand.neutral)
        const gesture =
          stageCast.mode === 'Circus' && player.character === 'Jester' && recognized === 'Jump'
            ? ''
            : recognized
        if (gesture && !player.gesture && now - player.started > 650) act(player, gesture, now)
        player.gesture = gesture
      }
    }
    if (stageCast.mode === 'Solo' && player.character === 'Street Star') {
      const tracked = hand.tracking && !!hand.neutral && !hand.recovering
      const allowed =
        !player.animation.active && !player.action && !player.gesture && now - player.started > 1050
      if (stageCast.phone) player.mobileDance.update(now, tracked ? hand.pose : null, allowed)
      const responseHand =
        tracked && (!stageCast.phone || (hand.pose.hand === 1 && hand.pose.confidence >= 0.8))
      const greeting = player.greeting.update(now, {
        tracked: responseHand,
        open: !!hand.pose?.open,
        allowed,
      })
      if (greeting) act(player, 'Wave', now)
      const response = player.soloResponse.update(
        now,
        responseHand ? hand.pose : null,
        allowed && !greeting,
      )
      if (response) act(player, response, now)
    }
  }
  stage.classList.toggle('tracked', count > 0)
  if (!count) lastFocusDraw = -Infinity
  if (!count && stageCast.phone)
    $('#mode-guide').textContent = 'Keep the entire open hand and wrist in view.'
  updateCalibration()
  const hand = selected().hand
  const needsRoom = (p) => p.frame?.fit < 0.25 && p.frame?.hangDepth > 0.55 && !p.animation.active
  const trackingLabel = (p) => (needsRoom(p) ? 'Raise hand for room' : 'Tracking')
  const text = stageCast.duo
    ? stageCast.cast
        .map(
          (p) =>
            p.name +
            ' · ' +
            (p.hand.tracking ? (p.hand.neutral ? trackingLabel(p) : 'Open hand') : 'Waiting'),
        )
        .join('   ')
    : count
      ? needsRoom(selected())
        ? 'Raise hand for room'
        : 'Tracking hand'
      : hand.neutral
        ? 'Hand lost'
        : hand.stable
          ? 'Hold still'
          : 'Show an open hand'
  if (status.textContent !== text) status.textContent = text
  schedule()
}
async function start(previous = null, recovering = null, deviceId = null, side = null) {
  if (camera.disabled || session || document.hidden) return
  if (!navigator.mediaDevices?.getUserMedia)
    return message('Camera access requires HTTPS or localhost and a supported browser.')
  const current = {}
  cameraDiagnostic = 'camera: requesting permission'
  lastTrackingReport = ''
  trackingInfo.hidden = false
  since = performance.now()
  frames = detections = trackingMs = physicsMs = 0
  rawHands = usableHands = 0
  session = current
  if ($('#debug').checked) $('#debug').onchange()
  if (handFocusToggle.checked) handFocusToggle.onchange()
  cameraSource.disabled = true
  clearHands(!!previous || !!recovering)
  message()
  if (!previous && !recovering && stageCast.cast.some((p) => p.character === 'Guitarist')) soundOn()
  camera.querySelector('span').textContent = 'Stop camera'
  status.textContent = previous
    ? 'Switching camera…'
    : recovering
      ? 'Restoring camera…'
      : 'Allow camera access'
  stage.classList.add('live', 'camera-transition')
  refresh()
  try {
    const result = await openCamera(
      side || previous?.next || recovering?.side || preferred,
      previous,
      () => session === current,
      recovering?.id || deviceId || (!previous ? preferredDeviceId : undefined),
      portraitTools.matches || compactPortrait(stage.clientWidth, stage.clientHeight),
    )
    if (!result) return
    const { stream } = result
    if (session !== current) return release(stream)
    Object.assign(current, result)
    preferred = current.side
    preferredDeviceId = current.id || ''
    mirror.checked = mirrors[preferred]
    refresh()
    cameraDiagnostic = 'camera: stream acquired'
    video.muted = true
    video.defaultMuted = true
    video.playsInline = true
    video.srcObject = stream
    stream.getVideoTracks()[0].onended = () => {
      if (session === current) stop('Camera disconnected. Reconnect it and start again.')
    }
    let playDeadline
    try {
      await Promise.race([
        video.play(),
        new Promise((_, reject) => {
          playDeadline = setTimeout(
            () => reject(new DOMException('Video start stalled', 'TimeoutError')),
            10000,
          )
        }),
      ])
    } finally {
      clearTimeout(playDeadline)
    }
    if (session !== current) return
    cameraDiagnostic = 'camera: video started'
    stage.classList.remove('camera-transition')
    status.textContent = 'Loading hand tracker'
    current.dispose = track(
      video,
      () => stageCast.cast.length,
      () => {
        if (session === current) clearHands(true)
      },
      () => {
        status.textContent = 'Show an open hand'
        if (recovering) {
          message('Could not switch cameras. Restored the previous view.')
          feedback = setTimeout(() => message(), 4000)
        }
        cameras(current).then((available) => {
          if (session !== current) return
          cameraSource.replaceChildren(
            ...current.devices.map(
              (device, index) => new Option(device.label || `Camera ${index + 1}`, device.deviceId),
            ),
          )
          cameraSource.value = current.id || ''
          cameraSource.hidden = current.devices.length < 2
          cameraSource.disabled = current.devices.length < 2
          flip.hidden = !available
          flip.title = current.next === 'user' ? 'Switch to front camera' : 'Switch to rear camera'
          flip.setAttribute('aria-label', flip.title)
        })
      },
      (hands, width, height, processingMs, sampleTime) => {
        if (session === current) onHands(hands, width, height, processingMs, sampleTime)
      },
      (reason) => {
        if (session === current) {
          cameraDiagnostic = reason || 'tracker: failed'
          stop('Hand tracking failed. Check your connection and start again. (' + cameraDiagnostic + ')')
        }
      },
      () => import('./landmarks-main.js').then((module) => module.createMainDetector()),
      (phase) => {
        if (session === current) cameraDiagnostic = phase
      },
    )
  } catch (e) {
    if (session !== current) return
    if (previous) {
      disconnect(true)
      if (deviceId) preferredDeviceId = previous.id || ''
      return start(null, previous)
    }
    const errors = {
      NotAllowedError:
        'Camera permission denied. Allow camera access in your browser settings and try again.',
      OverconstrainedError: 'Selected camera unavailable. Choose another camera and try again.',
      NotFoundError: 'No camera found. Connect a webcam and try again.',
      NotReadableError: 'Camera unavailable. Close other apps using it and try again.',
      TimeoutError:
        'Camera stream did not start. Close other camera apps or restart Safari and try again.',
    }
    stop(errors[e.name] || 'Could not start the camera. Check browser permissions and try again.')
  }
}
$('#quality').onchange = schedule
flip.onclick = () => {
  if (flip.hidden || !session?.next) return
  const previous = session
  disconnect(true)
  start(previous)
}
camera.onclick = () => {
  if (session) return stop()
  folkClock.reset()
  if (stageCast.duo || (stageCast.phone && stageCast.mode === 'Solo')) soundOn()
  start()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    voice?.stop()
    if (recording) void stopRecording()
    if (session) stop('Camera stopped while away. Start again when ready.')
    else stopAudio()
  }
  updateVoiceUI()
})
const canvas = $('#overlay canvas')
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault()
  camera.disabled = true
  stop('Graphics interrupted. Wait for recovery or reload the page.')
})
canvas.addEventListener('webglcontextrestored', () => {
  if (!render) return
  camera.disabled = false
  updateVoiceUI()
  message()
  schedule()
})
window.addEventListener('pagehide', () => {
  voice?.stop()
  recording?.cancel()
  recording = null
  if (recordingUrl) URL.revokeObjectURL(recordingUrl)
  if (sequenceUrl) URL.revokeObjectURL(sequenceUrl)
  stop()
})
new ResizeObserver(schedule).observe(stage)
try {
  render = createPuppet($('#overlay canvas'))
  for (const p of players) setPlayerCharacter(p, p.character)
  refresh()
} catch {
  camera.disabled = true
  message('3D rendering requires WebGL 2. Enable hardware acceleration or try another browser.')
}
