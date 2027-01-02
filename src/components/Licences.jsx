import { useEffect, useState } from 'react'
import { Markdown } from '@521studios/pfsrd2-display'
import { basedOn, creditLine } from '../licences.js'
import { useLicences } from '../useLicences.js'

const CC = <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
const ORC = <a href="https://azoralaw.com/orclicense/" target="_blank" rel="noreferrer">ORC License</a>
const by = (name, line) => <><cite>{name}</cite>. {line}</>

// r8kxw: a module's "Licences and credits" page (521-architect docs/architecture/module-sharing.md §11,
// whose words these are). An open module has one, and so has any copy of one.
export default function Licences({ module, onClose }) {
  const found = useLicences(module.id)
  return (
    <section className="detail licences-page" data-testid="licences-page">
      <div className="detail-head">
        <h2>Licences and credits</h2>
        <button type="button" className="link" onClick={onClose}>Close</button>
      </div>
      <LicencesText module={module} found={found} />
    </section>
  )
}

// module: { name, open, othersWork, credits }. found: useLicences' answer.
export function LicencesText({ module: { name, open, othersWork, credits }, found }) {
  const { ready, error, retry, orc, older, ogl, none, missing } = found
  const orcByHand = othersWork.filter((w) => w.licence === 'ORC')
  const others = othersWork.filter((w) => w.licence !== 'ORC')
  const anyOgl = ogl.length > 0 || older.pieces.length > 0 || others.some((w) => w.licence === 'OGL')
  const oglText = useOglText(anyOgl)
  const credit = open && creditLine({ ...open, year: new Date(open.at).getUTCFullYear() })
  const reserved = [...new Set([...(open?.reserved || []), ...credits.flatMap((c) => c.reserved || [])])]

  if (error) return <p className="error" role="alert">Couldn’t read the module’s licences: {error} <button type="button" className="link" onClick={retry}>Try again</button></p>
  if (!ready) return <p role="status">Reading the licences of everything in this module…</p>
  return (
    <div className="licences">
      {missing.length > 0 && (
        <p className="error" role="alert" data-testid="licences-missing">
          This page isn’t complete. We couldn’t get the licence of: {missing.join(', ')}. <button type="button" className="link" onClick={retry}>Try again</button>
        </p>
      )}
      {none.length > 0 && <p className="error" data-testid="licences-none">These came without a licence we can read: {none.join(', ')}.</p>}

      <h3>Story and pictures</h3>
      {open ? (
        <>
          <p>The story, characters, places, descriptions, maps and pictures are {CC}. The game rules, including creatures and hazards the author made or changed, are under the {ORC} (or the OGL where listed).</p>
          <p>{by(name, credit)}</p>
        </>
      ) : (
        <p>This module is a copy. What it was copied from is listed below, with its licences. The story and pictures the owner of this copy has added are theirs, and this page claims no licence for them. Game rules they add are under the {ORC} when they share this copy, because they’re built on ORC rules. The credit for those is “the owner of this copy”.</p>
      )}

      <h3>Game rules</h3>
      <h4>ORC Notice</h4>
      <p>This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations. All warranties are disclaimed as set forth therein.</p>
      <p><a href="https://azoralaw.com/orclicense/" target="_blank" rel="noreferrer">Read the ORC License</a></p>
      <h4>Attribution</h4>
      <p>This product is based on the following Licensed Material:</p>
      {!orc.length && !orcByHand.length && !credits.length && <p>None listed.</p>}
      <ul className="credit-lines">
        {orc.map((l) => <li key={l}><Markdown text={l} /></li>)}
        {orcByHand.map((w, i) => <li key={`h${i}`}>{w.name}. {w.credit}</li>)}
        {credits.map((c, i) => <li key={`c${i}`}>{basedOn(c)}</li>)}
      </ul>
      <p>If you use our Licensed Material in your own published works, please credit us as follows: {open ? by(name, credit) : <><cite>{name}</cite>, by the owner of this copy.</>}</p>
      <h4>Reserved Material</h4>
      <p>
        Reserved Material elements in this product include, but may not be limited to: {reserved.length > 0 && `${reserved.join(', ')}, and `}all elements designated as Reserved Material under the ORC License.{' '}
        {open ? 'The author also offers their own Reserved Material under CC BY 4.0.' : 'The authors this was copied from also offer their own Reserved Material under CC BY 4.0.'} This doesn’t change the licence of the game rules.
      </p>
      <h4>Expressly Designated Licensed Material</h4>
      <p>None.</p>

      {(others.length > 0 || anyOgl) && (
        <>
          <h3>Other people’s work</h3>
          <ul className="credit-lines">
            {others.map((w, i) => <li key={i}><strong>{w.name}</strong> ({w.licence === 'OGL' ? 'Open Game License' : w.licence}). {w.credit}</li>)}
          </ul>
        </>
      )}
      {anyOgl && (
        <>
          {ogl.length > 0 && (
            <>
              <p>These are Open Game Content, under the Open Game License Version 1.0a:</p>
              <ul className="credit-lines">
                {ogl.map((p) => <li key={p.name}><strong>{p.name}</strong>{p.except.length > 0 && `, except what is under the ORC License: ${p.except.join(', ')}`}<ul>{p.lines.map((l) => <li key={l}><Markdown text={l} /></li>)}</ul></li>)}
              </ul>
            </>
          )}
          {older.pieces.length > 0 && (
            <>
              <p>These entries also contain text from older books, under the OGL:</p>
              <ul className="credit-lines">{older.pieces.map((p) => <li key={p}>{p}</li>)}</ul>
              {older.lines.length > 0 && <p>Those books:</p>}
              <ul className="credit-lines">{older.lines.map((l) => <li key={l}><Markdown text={l} /></li>)}</ul>
            </>
          )}
          <h4>OPEN GAME LICENSE Version 1.0a</h4>
          <div className="ogl-text"><Markdown block text={oglText} /></div>
        </>
      )}

      {credits.length > 0 && (
        <>
          <h3>What this was copied from</h3>
          <ul className="credit-lines">
            {credits.map((c, i) => (
              <li key={i}>Based on {by(c.module, creditLine(c))} Story and pictures {CC}, game rules <a href="https://azoralaw.com/orclicense/" target="_blank" rel="noreferrer">ORC</a> (or the OGL where listed). This copy may have been changed.</li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function useOglText(needed) {
  const [text, setText] = useState('')
  useEffect(() => {
    if (needed) import('../oglText.js').then((m) => setText(m.default), () => setText('The text of the licence didn’t load. Reload the page to see it.'))
  }, [needed])
  return text
}
