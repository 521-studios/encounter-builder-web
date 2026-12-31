// Build-time config. Node-safe (no window / no top-level throw) so the API
// client's module graph can be unit-tested under `node --test`, where Vite's
// import.meta.env isn't injected. Browser-only concerns (redirect URI derived
// from window.location, authority validation) live in src/auth/oidc.js.
const env = import.meta.env ?? {}

export const config = {
  // The OIDC issuer (auth-service, or lets-roll before an env's cut-over), baked per-env at build time.
  authority: env.VITE_OIDC_AUTHORITY,
  // lets-roll's own host (its game pages). The issuer today, but not
  // after the auth-service cut-over (we5k.2.6), so it's its own setting.
  letsRollUrl: env.VITE_LETS_ROLL_URL || env.VITE_OIDC_AUTHORITY,
  clientId: env.VITE_OIDC_CLIENT_ID || 'encounter-builder-web',
  // API is same-origin (CloudFront routes /api/*); '' keeps fetch paths relative.
  apiBase: env.VITE_API_BASE || '',
  // The Report a problem button (tpp4w.5). Staging only until the whole feature is released.
  reports: env.VITE_REPORTS === '1',
  build: env.VITE_BUILD || 'dev', // the commit, sent with a report
}
