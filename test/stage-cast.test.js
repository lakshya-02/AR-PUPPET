import { test } from 'node:test'
import assert from 'node:assert/strict'
import { StageCast, soloCharacter } from '../src/stage-cast.js'

function create() {
  const players = [0, 1].map((index) => ({
    character: soloCharacter(index),
    assist: 'Manual',
    timeline: { index },
  }))
  return { stage: new StageCast(players), players }
}

test('four modes choose the intended cast and select the lead', () => {
  const { stage, players } = create()
  assert.equal(stage.mode, 'Solo')
  assert.deepEqual(stage.cast, [players[0]])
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
  assert.deepEqual(stage.switch('Circus'), { previous: 'Duo', changed: true, castChanged: true })
  assert.equal(stage.selected.character, 'Jester')
  assert.equal(stage.editing, 0)
  assert.deepEqual(stage.cast, [players[0]])
})

test('mode recall preserves only character and assist, not unrelated performer state', () => {
  const { stage, players } = create()
  const originalTimeline = players[0].timeline
  players[0].character = 'Robot'
  players[0].assist = 'Dance'
  stage.switch('Duo')
  players[0].character = 'Jester'
  players[1].assist = 'Dance'
  players[0].timeline.progress = 42
  stage.switch('Solo')
  assert.equal(players[0].character, 'Robot')
  assert.equal(players[0].assist, 'Dance')
  assert.equal(players[0].timeline, originalTimeline)
  assert.equal(players[0].timeline.progress, 42)
  stage.switch('Duo')
  assert.equal(players[0].character, 'Jester')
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
  assert.equal(stage.reset(), true)
  assert.equal(stage.selected.character, 'Street Star')
  assert.equal(stage.cast.length, 1)
  stage.switch('Duo')
  assert.equal(stage.selected.character, 'Kathputli')
  assert.throws(() => stage.switch('Unknown'), /Unknown stage mode/)
  assert.equal(stage.mode, 'Duo')
})
