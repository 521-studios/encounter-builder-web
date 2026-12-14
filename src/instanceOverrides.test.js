import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  overridesOf,
  templateMods,
  hasOverrides,
  overridesTemplate,
  tweaksKey,
  unmatchedTweaks,
  overridesSummary,
} from './instanceOverrides.js'

const ov = { pronouns: 'she/her', alignment: 'CE', initiative: 'Stealth +9', tweaks: [{ stat: 'Stealth', delta: 2 }] }

test('overrides ride as their own modification, apart from template layers', () => {
  const ref = { modifications: [{ template_game_id: 'T:elite', template_name: 'Elite' }, { instance_overrides: ov }] }
  assert.deepEqual(overridesOf(ref), ov)
  assert.deepEqual(templateMods(ref), [{ template_game_id: 'T:elite', template_name: 'Elite' }])
  assert.equal(overridesOf({ game_id: 'x' }), null)
})

test('hasOverrides ignores blank text and inert tweaks', () => {
  assert.equal(hasOverrides(null), false)
  assert.equal(hasOverrides({ pronouns: '  ', tweaks: [{ stat: 'Stealth', delta: 0 }, { stat: '', delta: 3 }] }), false)
  assert.equal(hasOverrides({ alignment: 'CE' }), true)
  assert.equal(hasOverrides({ tweaks: [{ stat: 'AC', delta: -1 }] }), true)
})

test('overridesTemplate turns tweaks into adjustment effects on the right paths', () => {
  assert.equal(overridesTemplate({ pronouns: 'he/him', tweaks: [] }), null) // text only: no server layer
  const t = overridesTemplate({
    tweaks: [
      { stat: 'Stealth', delta: 2 },
      { stat: 'perception', delta: -1 },
      { stat: 'AC', delta: '1' },
      { stat: 'Will', delta: 3 },
      { stat: "Lore (Gorum's)", delta: 1 },
      { stat: 'Athletics', delta: 0 }, // inert, dropped
      { stat: 'Athletics', delta: '1e999' }, // non-finite, dropped
      { stat: 'constructor', delta: 1 }, // not a fixed stat: a (missing) skill
    ],
  })
  const effects = t.monster_template.changes.map((c) => c.effects[0])
  assert.deepEqual(
    effects.map((e) => [e.operation, e.target, e.value]),
    [
      ['adjustment', "$.statistics.skills[?(@.name=='Stealth')].value", 2],
      ['adjustment', '$.senses.perception.value', -1],
      ['adjustment', '$.defense.ac.value', 1],
      ['adjustment', '$.defense.saves.will.value', 3],
      ['adjustment', "$.statistics.skills[?(@.name=='Lore (Gorum\\'s)')].value", 1],
      ['adjustment', "$.statistics.skills[?(@.name=='constructor')].value", 1],
    ],
  )
  assert.deepEqual(
    t.monster_template.changes.map((c) => c.text),
    ['Stealth +2', 'perception -1', 'AC +1', 'Will +3', "Lore (Gorum's) +1", 'constructor +1'],
  )
})

test('tweaksKey changes only when an effective tweak changes', () => {
  assert.equal(tweaksKey({ pronouns: 'a', tweaks: [] }), tweaksKey({ pronouns: 'b', tweaks: [{ stat: '', delta: '' }] }))
  assert.notEqual(tweaksKey({ tweaks: [{ stat: 'AC', delta: 1 }] }), tweaksKey({ tweaks: [{ stat: 'AC', delta: 2 }] }))
})

test('unmatchedTweaks flags a skill the creature lacks, never a fixed stat', () => {
  const creature = { stat_block: { statistics: { skills: [{ name: 'Athletics' }] } } }
  const tw = { tweaks: [{ stat: 'Athletics', delta: 1 }, { stat: 'Stealth', delta: 1 }, { stat: 'AC', delta: 1 }, { stat: '', delta: 1 }] }
  assert.deepEqual(unmatchedTweaks(tw, creature), [1])
})

test('overridesSummary joins the set lines', () => {
  assert.equal(overridesSummary(ov), 'she/her · CE · Initiative Stealth +9')
  assert.equal(overridesSummary({ alignment: 'LG' }), 'LG')
  assert.equal(overridesSummary(null), '')
})
