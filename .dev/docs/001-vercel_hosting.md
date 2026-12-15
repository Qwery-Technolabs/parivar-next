# Vercel: hosting and scheduled reminders

| | |
| --- | --- |
| **Type** | Free plan (Hobby) and paid plan (Pro). Next.js is open source, Vercel is not |
| **Account** | https://vercel.com, signed in with GitHub |
| **Where we use it** | Runs the live site. Its daily cron sends meeting reminders: `vercel.json`, `src/app/api/cron/reminders/route.js` |

## How to set it up

1. **Add New → Project** → import `Qwery-Technolabs/parivar-next`. Every push to `main` then deploys by itself.
2. Project → **Settings → Environment Variables**: add the `DB_*` keys (same as `.env`), the `VAPID_*` keys (`002-web_push_notifications.md`) and:

| Key | Value |
| --- | --- |
| `CRON_SECRET` | Not from Vercel: we make it. Run `openssl rand -hex 32`. Protects the reminders address |

3. **Redeploy** after changing any key. Never add the `SEED_ADMIN_*` keys here.

## Price (checked 15 Dec 2026)

| Plan | Price | Cron |
| --- | --- | --- |
| Hobby | Free, **personal and non-commercial use only** | Once a day, up to 59 minutes late |
| Pro | $20 a month with $20 usage included; extra developers $20 each | Every minute |

If Parivar is sold or run for a paying customer, the terms require Pro. Current prices: https://vercel.com/pricing

## Pros and cons

- **Good:** deploys on every push, made by the Next.js team, has a Mumbai region (`bom1`, next to our database).
- **Bad:** Pro is priced in dollars and charges for extra usage; Hobby sites can be paused above their limits.
- **Bad:** on Hobby, a more frequent cron makes the deploy fail.

## Alternatives

- **Own VPS with Node.js:** paid server. Reminders then run every minute without any cron. We look after the server.
- **Netlify:** free and paid plans, similar to Vercel.
- **Only for reminders, cron-job.org:** free and open source, runs up to every minute. Create a job for
  `https://parivar-lake.vercel.app/api/cron/reminders` every 5 minutes, with the header
  `Authorization: Bearer <CRON_SECRET>`. Safe beside Vercel's cron: nothing is sent twice.
