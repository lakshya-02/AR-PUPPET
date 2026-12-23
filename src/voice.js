const commands = new Map([
  ['wave', 'Wave'],
  ['bow', 'Bow'],
  ['jump', 'Jump'],
  ['nod', 'Nod'],
])
export function parseVoiceCommand(text) {
  return (
    commands.get(
      String(text)
        .trim()
        .toLowerCase()
        .replace(/[.!?]+$/, '')
        .trim(),
    ) || null
  )
}

export function voiceBlockReason({ hidden, graphicsReady, recording, mode, hasFrame, authored }) {
  if (hidden) return 'Return to this tab to use a voice cue.'
  if (!graphicsReady) return 'Graphics unavailable. Restore the stage before using voice cues.'
  if (mode === 'Music') return 'Voice cues are unavailable in Music. Choose Solo, Duo or Circus.'
  if (recording) return 'Stop recording before using a voice cue.'
  if (authored) return 'Return to Live controls before using a voice cue.'
  if (!hasFrame) return 'Show a calibrated hand, or stop the camera for manual preview.'
  return ''
}

export function createVoiceController({
  Recognition,
  onCommand,
  onStatus,
  eligible = () => true,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  const options = { langs: ['en-US'], processLocally: true, quality: 'command' }
  let active = null,
    timer,
    serial = 0,
    state = 'checking'
  const show = (next, message) => {
    state = next
    onStatus(next, message)
  }
  function supported() {
    // Do not accept the legacy online-only interface.
    return (
      typeof Recognition === 'function' &&
      'processLocally' in Recognition.prototype &&
      typeof Recognition.available === 'function' &&
      typeof Recognition.install === 'function'
    )
  }
  function abort(message = 'Voice cue cancelled.', notify = true) {
    serial++
    clearTimer(timer)
    const current = active
    active = null
    if (current) {
      current.onstart = current.onresult = current.onerror = current.onend = current.onnomatch = null
      try {
        current.abort()
      } catch {}
      if (notify) show('ready', message)
    }
  }
  async function check() {
    const token = ++serial
    if (!supported())
      return show('unsupported', 'Local voice recognition unavailable. Use the gesture buttons.')
    show('checking', 'Checking offline English…')
    try {
      const availability = await Recognition.available(options)
      if (token !== serial) return
      if (availability === 'available')
        show(
          'ready',
          'Offline English ready. Click Voice cue, wait for listening, then say Wave, Bow, Jump or Nod.',
        )
      else if (availability === 'downloadable' || availability === 'downloading')
        show(
          'setup',
          'First enable offline English to download its language pack. Then click Voice cue to listen.',
        )
      else show('unsupported', 'Offline English is unavailable. Use the gesture buttons.')
    } catch {
      if (token === serial)
        show('unsupported', 'Offline speech is blocked or unavailable. Use the gesture buttons.')
    }
  }
  async function install() {
    if (state !== 'setup' || !eligible()) return
    const token = ++serial
    show('installing', 'Preparing offline English…')
    try {
      const installed = await Recognition.install(options)
      if (token !== serial) return
      if (!installed)
        return show(
          'setup',
          'The browser could not install offline English. Check your internet connection, allow the download if prompted, then try Enable offline English again. Gesture buttons still work.',
        )
      await check()
    } catch {
      if (token === serial)
        show(
          'setup',
          'Offline English setup did not finish. Keep this tab active and click Enable offline English to retry. Gesture buttons still work.',
        )
    }
  }
  function listen() {
    if (state !== 'ready' || !eligible()) return
    const token = ++serial
    let recognition
    function current() {
      return token === serial && active === recognition
    }
    function finish(message, action = null) {
      if (!current()) return
      const allowed = eligible()
      abort(
        action && !allowed
          ? 'Voice cue cancelled because the selected performer is unavailable.'
          : message,
      )
      if (action && allowed) onCommand(action)
    }
    try {
      recognition = new Recognition()
      recognition.processLocally = true
      if (recognition.processLocally !== true) throw new Error('Local speech unavailable')
      recognition.lang = 'en-US'
      recognition.continuous = false
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      active = recognition
      recognition.onstart = () => {
        if (!current()) return
        clearTimer(timer)
        show('listening', 'Listening locally. Say exactly Wave, Bow, Jump or Nod.')
        timer = setTimer(() => finish('No cue heard. Click Voice cue and try again.'), 7000)
      }
      recognition.onresult = (event) => {
        if (!current()) return
        const results = event.results
        for (let i = event.resultIndex || 0; i < results.length; i++) {
          if (!results[i].isFinal) continue
          const action = parseVoiceCommand(results[i][0]?.transcript)
          finish(action ? action + ' cue recognized.' : 'Say wave, bow, jump, or nod.', action)
          return
        }
      }
      recognition.onnomatch = () => finish('No voice cue matched. Use the gesture buttons.')
      recognition.onerror = ({ error }) => {
        const message = {
          'not-allowed':
            'Microphone permission denied. Allow microphone in browser site settings or use gesture buttons.',
          'service-not-allowed':
            'Local recognition is blocked by browser settings. Use gesture buttons.',
          'audio-capture': 'Microphone unavailable. Check the selected input device and try again.',
          'language-not-supported':
            'Offline English is unavailable. Reload and enable offline English first.',
          'no-speech': 'No speech detected. Click Voice cue and say one command clearly.',
        }[error]
        finish(message || 'No usable local voice cue. Use gesture buttons.')
      }
      recognition.onend = () => finish('Listening ended. No command was used.')
      show('listening', 'Starting local listener. Allow microphone if prompted.')
      timer = setTimer(
        () => finish('Microphone did not start. Check browser permission and retry.'),
        12000,
      )
      recognition.start()
    } catch {
      // The constructor/assignment can fail before assigning active.
      if (active === recognition && recognition) abort('Could not start local voice recognition.')
      else show('unsupported', 'Local voice recognition unavailable. Use the gesture buttons.')
    }
  }
  return {
    check,
    install,
    listen,
    stop: () => {
      if (active) abort()
      else if (state === 'installing') {
        serial++
        show('setup', 'Offline setup paused. Use the gesture buttons or enable again.')
      }
    },
    get state() {
      return state
    },
  }
}
