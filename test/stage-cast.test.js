import { test } from 'node:test'
import assert from 'node:assert/strict'
import { StageCast, releasedCharacter, defaultCharacter, phoneProfile } from '../src/stage-cast.js'

function create() {
  const players = [0, 1].map((index) => ({
    character: defaultCharacter(index),
    assist: 'Manual',
    timeline: { index },
  }))
  return { stage: new StageCast(players), players }
}

test('three released modes choose the fixed cast and select the lead', () => {
  const { stage, players } = create()
  assert.equal(stage.mode, 'Music')
  assert.deepEqual(stage.cast, [players[0]])
  assert.equal(stage.selected.character, 'Guitarist')
  assert.deepEqual(stage.switch('Solo'), { previous: 'Music', changed: true, castChanged: false })
  assert.equal(stage.selected.character, 'Street Star')
  assert.deepEqual(stage.switch('Music'), { previous: 'Solo', changed: true, castChanged: false })
  assert.equal(stage.selected.character, 'Guitarist')
  assert.equal(stage.allowsCharacter('Guitarist'), true)
  assert.equal(stage.allowsCharacter('Street Star'), false)
  assert.equal(stage.choose(1), false)
  assert.deepEqual(stage.switch('Duo'), { previous: 'Music', changed: true, castChanged: true })
  assert.deepEqual(
    stage.cast.map((p) => p.character),
    ['Kathputli', 'Folk Dancer'],
  )
  assert.equal(stage.choose(1), true)
  assert.equal(stage.selected, players[1])
  assert.equal(stage.allowsCharacter('Folk Dancer'), true)
  assert.equal(stage.allowsCharacter('Kathputli'), false)
  assert.equal(stage.allowsCharacter('Jester'), false)
  assert.throws(() => stage.switch('Circus'), /Unknown stage mode/)
  assert.deepEqual(stage.switch('Solo'), { previous: 'Duo', changed: true, castChanged: true })
  assert.equal(stage.selected.character, 'Street Star')
  assert.equal(stage.editing, 0)
  assert.deepEqual(stage.cast, [players[0]])
})

test('mode recall preserves assist and timeline state but never recalls excluded casts', () => {
  const { stage, players } = create()
  stage.switch('Solo')
  const originalTimeline = players[0].timeline
  players[0].character = 'Robot'
  players[0].assist = 'Dance'
  stage.switch('Duo')
  players[0].character = 'Jester'
  players[1].assist = 'Dance'
  players[0].timeline.progress = 42
  stage.switch('Solo')
  assert.equal(players[0].character, 'Street Star')
  assert.equal(players[0].assist, 'Dance')
  assert.equal(players[0].timeline, originalTimeline)
  assert.equal(players[0].timeline.progress, 42)
  stage.switch('Duo')
  assert.equal(players[0].character, 'Kathputli')
  assert.equal(players[1].assist, 'Dance')
})

test('reset forgets saved mode choices, same-mode selection does not replace cast', () => {
  const { stage, players } = create()
  stage.switch('Duo')
  players[0].character = 'Robot'
  stage.choose(1)
  const cast = stage.cast
  assert.deepEqual(stage.switch('Duo'), { previous: 'Duo', changed: false, castChanged: false })
  assert.equal(stage.selected, players[0])
  assert.equal(stage.cast, cast)
  assert.equal(stage.selected.character, 'Kathputli')
  assert.equal(stage.reset(), true)
  assert.equal(stage.selected.character, 'Guitarist')
  assert.equal(stage.cast.length, 1)
  stage.switch('Duo')
  assert.equal(stage.selected.character, 'Kathputli')
  assert.throws(() => stage.switch('Unknown'), /Unknown stage mode/)
  assert.equal(stage.mode, 'Duo')
})

test('Duo defaults to live-only auto dance and remembers explicit manual overrides', () => {
  const { stage: cast } = create()
  cast.switch('Duo')
  assert.deepEqual(
    cast.cast.map((p) => p.assist),
    ['Auto dance', 'Auto dance'],
  )
  cast.cast[0].assist = 'Manual'
  cast.switch('Solo')
  assert.equal(cast.cast[0].assist, 'Manual')
  cast.switch('Duo')
  assert.deepEqual(
    cast.cast.map((p) => p.assist),
    ['Manual', 'Auto dance'],
  )
})

test('old character names cannot change a fixed released performer', () => {
  const { stage } = create()
  for (const character of ['Robot', 'Jester', 'Imported', 'DVR']) {
    assert.equal(releasedCharacter(character), false)
    assert.equal(stage.allowsCharacter(character), false)
  }
  for (const character of ['Street Star', 'Guitarist', 'Kathputli', 'Folk Dancer'])
    assert.equal(releasedCharacter(character), true)
  assert.equal(stage.allowsCharacter('Street Star'), false)
  assert.equal(stage.allowsCharacter('Guitarist'), true)
  stage.switch('Duo')
  assert.equal(stage.allowsCharacter('Kathputli'), true)
  assert.equal(stage.allowsCharacter('Folk Dancer'), false)
  stage.choose(1)
  assert.equal(stage.allowsCharacter('Kathputli'), false)
  assert.equal(stage.allowsCharacter('Folk Dancer'), true)
})

test('physical coarse phone profile keeps Music default and forbids Duo on rotation', () => {
  for (const [width, height, coarse, expected] of [
    [390, 844, true, true],
    [844, 390, true, true],
    [768, 1024, true, false],
    [1366, 768, false, false],
    [390, 844, false, false],
    [599, 900, true, true],
    [600, 900, true, false],
  ]) {
    assert.equal(phoneProfile(width, height, coarse), expected)
  }
  const { players } = create()
  const phone = new StageCast(players, true)
  assert.equal(phone.mode, 'Music')
  assert.equal(phone.selected.character, 'Guitarist')
  assert.equal(phone.allowsMode('Duo'), false)
  assert.throws(() => phone.switch('Duo'), /tablet and desktop/)
  assert.equal(phone.mode, 'Music')
  phone.switch('Solo')
  assert.equal(phone.setPhone(true), null)
  assert.equal(phone.mode, 'Solo')
  phone.reset()
  assert.equal(phone.mode, 'Music')
  phone.setPhone(false)
  phone.switch('Duo')
  assert.equal(phone.cast.length, 2)
  const transition = phone.setPhone(true)
  assert.deepEqual(transition, { previous: 'Duo', changed: true, castChanged: true })
  assert.equal(phone.cast.length, 1)
  assert.equal(phone.selected.character, 'Guitarist')
})
