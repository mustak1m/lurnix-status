# Lurnix Status incident-management upgrade

This bundle is based on the supplied status-page source. It preserves the existing public `index.html` layout and UptimeRobot integration, and adds D1-backed written incidents plus a Cloudflare Access-protected admin page.

## Files

- `index.html` — complete existing page with only incident-feed/timestamp changes.
- `functions/api/status.js` — complete existing UptimeRobot endpoint, with a small fix for string `"0"` outage durations.
- `functions/api/incidents.js` — public read-only D1 feed.
- `functions/api/admin/incidents.js` — admin read/write API; protect this route with Cloudflare Access.
- `admin.html` — incident creation and update interface.
- `migrations/0001_incidents.sql` — D1 schema.
- `wrangler.toml` — D1 binding; replace the database ID placeholder.
- `_redirects` — maps `/admin` to `/admin.html`.

## Setup

1. Create the D1 database: `npx wrangler d1 create lurnix-status-incidents`.
2. Put the returned ID into `wrangler.toml` in place of `REPLACE_WITH_YOUR_D1_DATABASE_ID`. Confirm the `name` matches your actual existing Pages project if you use Wrangler deploy commands.
3. Apply the schema: `npx wrangler d1 migrations apply lurnix-status-incidents --remote`.
4. In the existing Cloudflare Pages project, add a D1 database binding named `DB` pointing to `lurnix-status-incidents` (Settings → Functions → D1 database bindings). This is important for production and preview environments separately.
5. Configure Cloudflare Access for the same hostname:
   - Application 1: path `/admin*`, Allow only your email.
   - Application 2: path `/api/admin/*`, same Allow policy.
   - Do not protect `/api/incidents`; the public status page needs read access.
6. Deploy these files to the existing Pages project. Keep your existing `UPTIMEROBOT_API_KEY` secret. Do not create a second Pages project.
7. Visit `/admin`, publish a test incident, and verify it appears on the public page. Test `/api/admin/incidents` in a signed-out/private browser; it must be blocked by Access.

## Existing incidents.json

The supplied project has `incidents.json` containing `[]`, so there are no existing written incidents to migrate. Leave that file in place for now; the updated frontend no longer reads it.

## Important deployment notes

- `wrangler.toml` uses the project name shown in the supplied README (`lurnix-academy-status`). If your actual Pages project has another name, change `name` to that exact name before deploying.
- Configure the D1 binding for both production and preview if you test preview deployments.
- The admin API relies on Cloudflare Access for authentication. Do not deploy it publicly without the Access applications in place.
- Do not change or remove the existing `UPTIMEROBOT_API_KEY` secret.
- Automatic incident recovery time is sourced from UptimeRobot logs; an ongoing outage has no recovery timestamp until UptimeRobot records recovery.
