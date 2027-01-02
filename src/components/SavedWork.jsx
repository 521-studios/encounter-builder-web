import { savedWork } from '../store/localStore.js'

// 04mpl.6: what the no-sign-in builder keeps in this browser, for someone the app is closed to. Nothing if it holds none.
export default function SavedWork() {
  const work = savedWork()
  if (!work) return null
  const download = () => {
    const url = URL.createObjectURL(new Blob([work], { type: 'application/json' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'encounter-builder.json' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  return (
    <section className="saved-work">
      <h2>Your encounters are still saved in this browser</h2>
      <p>You can download a copy to keep. Encounter Builder can't load it back in yet.</p>
      <div className="access-buttons"><button type="button" onClick={download}>Download your work</button></div>
    </section>
  )
}
