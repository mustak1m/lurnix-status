# Lurnix Academy status page

A separate Cloudflare Pages project, so the status page stays up even when the
main site is down. Live data comes from UptimeRobot through
`functions/api/status.js`; the browser never sees the API key or monitor URLs.

## Deploy

1. UptimeRobot → Integrations & API → API → create a **Read-only API key**.
2. From this folder:
   ```
   npx wrangler pages project create lurnix-academy-status --production-branch main
   npx wrangler pages secret put UPTIMEROBOT_API_KEY --project-name lurnix-academy-status
   npx wrangler pages deploy . --project-name lurnix-academy-status --branch main
   ```
3. Open https://lurnix-academy-status.pages.dev

## Writing an incident

Edit `incidents.json` and deploy again (step 2, last command). Each incident has
a title and a list of updates; every update shows as its own entry, newest first.

```json
[
  {
    "title": "Video Server outage",
    "updates": [
      { "status": "investigating", "at": "2026-12-11T15:22:00+06:00", "message": "Videos are not loading. We are looking into it." },
      { "status": "resolved",      "at": "2026-12-11T16:05:00+06:00", "message": "Fixed. Videos play normally again." }
    ]
  }
]
```

- `status`: `investigating` (red), `identified` (red), `monitoring` (amber),
  `resolved` (green), `maintenance` (blue).
- `at`: when the update was posted. Keep the `+06:00` for Bangladesh time.
- `until` (optional, maintenance only): when the maintenance ends.
- An incident whose latest update is not `resolved` also appears as a banner
  under the headline. Maintenance banners disappear after `until`
  (or after 24 hours).
- `incidents.example.json` has a full example.

Outages UptimeRobot detects on its own are listed automatically (grey entries)
unless you've written an incident within an hour of them.

## Settings (top of the script in index.html)

- `GROUPS`: which monitors appear under which heading. Names must match the
  monitor names in UptimeRobot exactly.
- `DEFAULT_WINDOW`: `"24h"`, `"7d"` or `"30d"`. Visitors can switch with the
  buttons; `#7d` in the link opens that window directly.
- `SHOW_AUTO_OUTAGES`: set to `false` to list only incidents you write.

Response times: the number next to each status is the latest check; "avg" is the
average of the last hour of checks.
