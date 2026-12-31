import { emptyOverrides } from '../instanceOverrides.js'

// The fields a homebrew creature keeps beside its stat block (hzg8) while Monster Lab's
// editor can't open on it: pronouns, alignment and an initiative note ("Stealth +9"). Every
// edit persists at once (no Save). The name lives in the card's existing name field.
export default function InstanceOverrides({ overrides, onChange }) {
  const ov = { ...emptyOverrides(), ...overrides }
  const field = (name, placeholder = name) => (
    <input aria-label={name} placeholder={placeholder} value={ov[name]} onChange={(e) => onChange({ ...ov, [name]: e.target.value })} />
  )
  return (
    <fieldset className="instance-overrides">
      <legend>Overrides</legend>
      <div className="instance-overrides-fields">
        {field('pronouns')}
        {field('alignment')}
        {field('initiative', 'initiative, e.g. Stealth +9')}
      </div>
    </fieldset>
  )
}
