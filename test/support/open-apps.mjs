// 04mpl.6: a sign-in that can see every app, and the public list that says the same, for tests that aren't about that.
import { access } from '../../src/access.js'

export const APPS = ['lets-roll', 'encounter-builder', 'party-treasure', 'monster-lab', 'rules-reference', 'account']
export const token = (claims = {}) => `h.${Buffer.from(JSON.stringify({ sub: 'gm', apps: APPS, ...claims })).toString('base64url')}.s`
// Leaves the public list in this browser, which the page falls back on when it can't be fetched.
export async function publicApps(apps = APPS) {
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ apps }))
  await access.openToAll()
  globalThis.fetch = real
}
