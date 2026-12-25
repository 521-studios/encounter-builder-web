import { bandLabel, BAND_LABELS } from '../pf2eRules.js'

// The threat band where space is tight: "Low+", read out as "Low or higher" (3qik).
export default function ThreatShort({ band }) {
  if (!band.threatMin) return bandLabel(band)
  return (
    <>
      <span aria-hidden="true">{BAND_LABELS[band.threat]}+</span>
      <span className="sr-only">{bandLabel(band)}</span>
    </>
  )
}
