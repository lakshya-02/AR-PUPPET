const defaults = {
  Solo: ['Street Star', 'Folk Dancer'],
  Music: ['Guitarist', 'Folk Dancer'],
  Duo: ['Kathputli', 'Folk Dancer'],
  Circus: ['Jester', 'Folk Dancer'],
}

/** @param {number} index */
export function soloCharacter(index) {
  return defaults.Solo[index]
}

/**
 * Mode policy remembers only character and assist choices. Performer identity,
 * timeline, tracking, physics and render state remain owned by each performer.
 * @template {{character: string, assist: string}} Player
 */
export class StageCast {
  #mode = 'Solo'
  #editing = 0
  /** @type {Map<string, {character: string, assist: string}[]>} */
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
    return this.#mode !== 'Music' || character === defaults.Music[0]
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
        this.players.map(({ character, assist }) => ({ character, assist })),
      )
      const memory = this.#memory.get(name)
      this.players.forEach((p, i) => {
        const choice = memory?.[i] || { character: defaults[name][i], assist: 'Manual' }
        p.character = choice.character
        p.assist = choice.assist
      })
      // Music is always the single acoustic Guitarist, even after recalling a saved mode.
      if (name === 'Music') this.players[0].character = defaults.Music[0]
      this.#mode = name
    }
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
