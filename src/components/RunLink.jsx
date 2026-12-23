import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { fetchGames } from '../api/letsroll.js'
import { errorMessage } from '../api/errors.js'
import { runContext } from '../context.js'

// oxgu.2: linking a run to a lets-roll game is opt-in. A linked run can push combat
// into that game, and its released loot goes to that game's party in Party Treasure
// (parties are keyed by lets-roll game until oxgu.3, so one choice sets both).
export default function RunLink({ run, onChange }) {
  const [games, setGames] = useState(null)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    fetchGames()
      .then((gs) => alive && setGames((gs || []).filter((g) => g.am_gm)))
      .catch((e) => alive && setError(`Could not load your Let’s Roll games: ${errorMessage(e)}`))
    return () => {
      alive = false
    }
  }, [])

  async function link(gameId) {
    setSaving(true)
    setError(null)
    try {
      onChange(runContext(await api.updateRun(run.runId, { lets_roll_game_id: gameId, party_id: gameId }), run.moduleName, run.moduleSource))
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  const linked = run.letsRollGameId
  // Keep a linked game selectable even when the games list doesn't include it.
  const options = games && linked && !games.some((g) => String(g.id) === linked) ? [...games, { id: linked, name: `Game ${linked}` }] : games || []

  return (
    <section className="run-link" data-testid="run-link">
      <h3>Play in Let’s Roll</h3>
      <p className="muted">
        Optional. Link this run to a Let’s Roll game you GM to send combat to it, and to release treasure to its party.
      </p>
      <label className="field">
        <span>Let’s Roll game</span>
        <select aria-label="Let’s Roll game" value={linked} disabled={saving || games === null} onChange={(e) => link(e.target.value)}>
          <option value="">Not linked</option>
          {options.map((g) => (
            <option key={g.id} value={String(g.id)}>{g.name}</option>
          ))}
        </select>
      </label>
      {games?.length === 0 && !linked && <p className="muted">You don’t GM any Let’s Roll games.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
