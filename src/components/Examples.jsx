import { moduleContext } from '../context.js'
import CopyModuleButton, { copyOf } from './CopyModuleButton.jsx'

// r8kxw: modules open to everyone, signed in or not. modules: the caller's own, to say which they've copied.
// onCopy: signed out, what "Make my own copy" does (it asks them to sign in).
export default function Examples({ examples, modules = [], onOpen, onCopy }) {
  return examples.length > 0 && (
    <div className="shared-modules" data-testid="example-modules">
      <h3>Example adventures</h3>
      <p className="muted">Anyone can read these. Make your own copy to change it or run it{onCopy ? ' (you’ll need to sign in)' : ''}.</p>
      <ul className="campaign-list card-grid">
        {examples.map((m) => (
          <li key={m.id} className="module-row">
            <button className="campaign module" onClick={() => onOpen(moduleContext(m))}>{m.name}</button>
            <span className="muted">By {m.open.holder}.{m.access === 'owner' ? ' This one is yours.' : copyOf(modules, m.id) ? ' You have a copy.' : ''}</span>
            {m.access !== 'owner' && <div className="copy-actions"><CopyModuleButton moduleId={m.id} name={m.name} have={copyOf(modules, m.id)} onOpen={onOpen} onCopy={onCopy} /></div>}
          </li>
        ))}
      </ul>
    </div>
  )
}
