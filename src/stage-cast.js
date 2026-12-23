const defaults = {
  Solo: ['Street Star', 'Folk Dancer'],
  Music: ['Guitarist', 'Folk Dancer'],
  Duo: ['Kathputli', 'Folk Dancer'],
}

/**
 * Real touch phones remain phones during landscape rotation; a narrow
 * desktop browser is not a phone. Screen dimensions are physical CSS pixels.
 * @param {number} width
 * @param {number} height
 * @param {boolean} coarse
 */
export function phoneProfile(width, height, coarse) {
  return !!coarse && Math.min(width, height) > 0 && Math.min(width, height) <= 600
}

/** @param {string} character */
export function releasedCharacter(character) {
  return Object.values(defaults).some((cast) => cast.includes(character))
}

/** @param {number} index */
export function soloCharacter(index) {
  return defaults.Solo[index]
}

/**
 * Mode policy remembers only assist choices; released mode casts are fixed. Performer identity,
 * timeline, tracking, physics and render state remain owned by each performer.
 * @template {{character: string, assist: string}} Player
 */
export class StageCast {
  /** @type {keyof typeof defaults} */
  #mode = 'Solo'
  #editing = 0
  #phone = false
  /** @type {Map<string, string[]>} */
  #memory = new Map()
  #cast

  /** @param {Player[]} players */
  constructor(players, phone = false) {
    if (players.length !== 2) throw new Error('The stage supports two performer slots.')
    this.players = players
    this.#cast = [players[0]]
    this.#phone = phone
    if (phone) this.reset()
  }

  get mode() {
    return this.#mode
  }
  get phone() {
    return this.#phone
  }
  /** @param {boolean} phone */
  setPhone(phone) {
    this.#phone = phone
    return phone && this.duo ? this.switch('Music') : null
  }
  /** @param {string} name */
  allowsMode(name) {
    return Object.hasOwn(defaults, name) && !(this.#phone && name === 'Duo')
  }
  get duo() {
    return this.#mode === 'Duo'
  }
  get cast() {
    return this.#cast
  }
  get editing() {
    return this.#editing
  }
  get selected() {
    return this.players[this.#editing]
  }

  /** @param {string} character */
  allowsCharacter(character) {
    return character === defaults[this.#mode][this.#editing]
  }

  /** @param {number} index */
  choose(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.#cast.length) return false
    this.#editing = index
    return true
  }

  /** @param {keyof typeof defaults} name */
  switch(name) {
    if (!Object.hasOwn(defaults, name)) throw new Error('Unknown stage mode.')
    if (!this.allowsMode(name)) throw new Error('Duo is available on tablet and desktop.')
    const previous = this.#mode
    const changed = previous !== name
    const castChanged = this.duo !== (name === 'Duo')
    if (changed) {
      this.#memory.set(
        previous,
        this.players.map(({ assist }) => assist),
      )
      const memory = this.#memory.get(name)
      this.players.forEach((p, i) => {
        p.assist = memory?.[i] || (name === 'Duo' ? 'Auto dance' : 'Manual')
      })
      this.#mode = name
    }
    this.players.forEach((p, i) => {
      p.character = defaults[name][i]
    })
    if (castChanged) this.#cast = this.duo ? this.players : [this.players[0]]
    this.#editing = 0
    return { previous, changed, castChanged }
  }

  reset() {
    const castChanged = this.duo
    this.#memory.clear()
    this.#mode = this.#phone ? 'Music' : 'Solo'
    this.#editing = 0
    this.#cast = [this.players[0]]
    this.players.forEach((p, i) => {
      p.character = defaults[this.#mode][i]
      p.assist = 'Manual'
    })
    return castChanged
  }
}
