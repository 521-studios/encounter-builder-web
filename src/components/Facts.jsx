import { Fragment } from 'react'

// rows: [label, text]; one with no text is left out.
export default function Facts({ rows }) {
  const filled = rows.filter(([, v]) => v)
  return filled.length > 0 && (
    <dl className="facts">
      {filled.map(([k, v]) => (
        <Fragment key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </Fragment>
      ))}
    </dl>
  )
}
