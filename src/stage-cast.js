const defaults = {
  Solo: ['Street Star', 'Folk Dancer'],
  Music: ['Guitarist', 'Folk Dancer'],
  Duo: ['Kathputli', 'Folk Dancer'],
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
  /** @type {Map<string, string[]>} */
  #memory = new Map()
  #cast

  /** @param {Player[]} players */
  constructor(players) {
    if (players.length !== 2) throw new Error('The stage supports two performer slots.')
    this.players = players
    this.#cast = [players[0]]
  }

  get mode() {
    return this.#mode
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
    this.#mode = 'Solo'
    this.#editing = 0
    this.#cast = [this.players[0]]
    this.players.forEach((p, i) => {
      p.character = defaults.Solo[i]
      p.assist = 'Manual'
    })
    return castChanged
  }
}
