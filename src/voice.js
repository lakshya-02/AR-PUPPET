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
      current.onresult = current.onerror = current.onend = current.onnomatch = null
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
      if (availability === 'available') show('ready', 'English voice cues ready.')
      else if (availability === 'downloadable' || availability === 'downloading')
        show('setup', 'Enable offline English to use voice cues. This may download a language pack.')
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
        return show('setup', 'Offline English was not installed. Use the buttons or try again.')
      await check()
    } catch {
      if (token === serial)
        show('setup', 'Offline English setup did not finish. Use the buttons or try again.')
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
      abort(message)
      if (action && eligible()) onCommand(action)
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
      recognition.onerror = ({ error }) =>
        finish(
          error === 'not-allowed' || error === 'service-not-allowed'
            ? 'Microphone permission denied. Use the gesture buttons.'
            : 'No usable local voice cue. Use the gesture buttons.',
        )
      recognition.onend = () => finish('Listening ended. No command was used.')
      show('listening', 'Listening locally for one cue…')
      timer = setTimer(() => finish('Voice cue timed out.'), 5000)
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
