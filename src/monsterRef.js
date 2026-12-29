import { idsOf } from './ids.js'
import { hasOverrides, templateMods } from './instanceOverrides.js'
import { isCustomRef } from './model.js'

// Build a monster's ContentRef from its applied-template stack — the round-trip
// contract the template feature rests on:
//   empty stack -> pristine  { entry_id, game_id }
//   non-empty   -> derived   { base:{entry_id, game_id}, modifications:[{template_entry_id,
//                              template_game_id, template_name}], json:<last resolved creature> }
// json is the resolved snapshot for downstream/released consumers; modifications
// are the provenance MonsterView re-applies to reconstruct the stack on load.
// Instance overrides (hzg8), when set, ride as the LAST modification; `resolved` is
// the creature after every layer (overrides included) and becomes the snapshot. An
// overrides-only ref is derived too, so its snapshot must be the base creature.
// base: the creature's { entry_id, game_id }; an older ref has only the game_id.
export function buildMonsterRef(base, stack, overrides = null, resolved = null) {
  const ov = hasOverrides(overrides)
  if ((!stack || stack.length === 0) && !ov) return idsOf(base)
  const mods = (stack || []).map((s) => ({
    ...idsOf(s.template, { to: 'template_' }),
    template_name: s.template.name,
  }))
  if (ov) mods.push({ instance_overrides: overrides })
  const top = stack && stack.length ? stack[stack.length - 1].creature : null
  return { base: idsOf(base), modifications: mods, json: resolved || top }
}

// h1hn.36: a Monster Lab creature's ref with the GM's identity overrides (no stat
// tweaks: the Lab is where stats change). The Lab's Mods, base and json stay as they
// are; only the instance_overrides element is added, replaced or dropped.
export function labRefWithOverrides(ref, overrides) {
  const { tweaks, ...identity } = overrides || {} // eslint-disable-line no-unused-vars
  const mods = templateMods(ref)
  if (hasOverrides(identity)) mods.push({ instance_overrides: identity })
  const { modifications, ...rest } = ref // eslint-disable-line no-unused-vars
  return mods.length ? { ...rest, modifications: mods } : rest
}

// 94yz: `ref` with the GM's identity overrides in place of the ones it has. snapshot is the
// creature it stands for, for a ref that has had no json of its own until now.
export function refWithIdentity(ref, overrides, snapshot) {
  if (isCustomRef(ref)) return labRefWithOverrides(ref, overrides) // it's all json
  const mods = templateMods(ref)
  if (hasOverrides(overrides)) mods.push({ instance_overrides: overrides })
  const { base, modifications, json, ...bare } = ref // eslint-disable-line no-unused-vars
  if (!mods.length) return base || bare
  return { base: base || bare, modifications: mods, json: json || snapshot }
}
