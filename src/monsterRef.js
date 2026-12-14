import { hasOverrides } from './instanceOverrides.js'

// Build a monster's ContentRef from its applied-template stack — the round-trip
// contract the template feature rests on:
//   empty stack -> pristine  { game_id }
//   non-empty   -> derived   { base:{game_id}, modifications:[{template_game_id,
//                              template_name}], json:<last resolved creature> }
// json is the resolved snapshot for downstream/released consumers; modifications
// are the provenance MonsterView re-applies to reconstruct the stack on load.
// Instance overrides (hzg8), when set, ride as the LAST modification; `resolved` is
// the creature after every layer (overrides included) and becomes the snapshot. An
// overrides-only ref is derived too, so its snapshot must be the base creature.
export function buildMonsterRef(baseGameId, stack, overrides = null, resolved = null) {
  const ov = hasOverrides(overrides)
  if ((!stack || stack.length === 0) && !ov) return { game_id: baseGameId }
  const mods = (stack || []).map((s) => ({
    template_game_id: s.template.game_id,
    template_name: s.template.name,
  }))
  if (ov) mods.push({ instance_overrides: overrides })
  const top = stack && stack.length ? stack[stack.length - 1].creature : null
  return { base: { game_id: baseGameId }, modifications: mods, json: resolved || top }
}
