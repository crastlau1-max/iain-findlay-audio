# Iain Findlay

Portfolio, direct booking and live hub. Express on Node 18+, plain HTML/CSS/ES modules, no build step.

```
npm install
cp .env.example .env     # optional, the site runs in preview mode without keys
npm start                # http://localhost:3000
npm test
```

## Pages
- `/` hero, stats, services
- `/credits` full catalog, 50 per page
- `/book` booking profile: overview, services, samples, reviews, FAQ
- `/book/request` four step quote request (service, project, account, review)
- `/signin`, `/account` client accounts: projects, profile, password
- `/project/:id` project thread, proposal, payment, delivery approval, revisions, review
- `/course`, `/live`
- `/terms` booking, deposit, stem delivery and loyalty terms

## Course page
Everything on `/course` comes from `config/studio.json → course`: venue, address, parking, hours, the three days and their topics, `sessions` (each `{ "start": "2027-02-06", "end": "2027-02-08", "seatsLeft": 6, "full": false, "note": "" }`), requirements, what to bring, what's included, gear, policies and FAQ answers. Anything left as `null` or empty shows as "To be announced".

## Accounts
Clients sign up with email and password (scrypt hashes in `data/accounts.json`, signed `if_user` cookie, 30 days). A quote request needs an account. Confirmation and password reset links go out through Resend (see `lib/mail.js`); without email configured they're printed in the server log. A client sees projects they started while signed in, and, after confirming their email, older projects sent from that address. Old `/project/<token>` links keep working.

## Reviews
Clients can review a project once it's completed. Reviews live in `data/reviews.json` and show on `/book`. The admin API can add reviews from another platform (`POST /api/admin/reviews` with `name`, `stars`, `text`, `date`, `source`), hide them or add a reply (`PATCH /api/admin/reviews/:id`).

## Credits pipeline (`lib/catalog.js`)
1. **Muso.ai, no API needed.** `data/muso-export.txt` holds every credit on the public Muso profile (257), read page by page from muso.ai: track id, title, artists, release date, roles and the release cover. `npm run import:muso` turns it into `data/muso-snapshot.json`, which the site serves. To refresh later, re-export the pages into that file and run the import again. If you ever add `MUSO_API_KEY`, the server syncs from the official API instead.
2. **Overrides.** `data/credit-overrides.json` fixes spelling (Muso lists many Kid Cudi tracks as "Kid Kudi"), merges legal names (Onika Maraj, Tauheed Epps), and excludes five "Release the Hounds" entries by other artists that Muso matched by title.
3. **Certifications.** `data/certifications.json` holds RIAA and Grammy recognition, each with a source link. Nothing is badged without an entry.
4. **Covers.** In order: a cover you set in `data/artwork-overrides.json` (URL or a file in `public/covers/`), then the release cover Muso links to the credit (640px from Spotify's image CDN), then Deezer, then Apple. Tracks from the same release share a cover.
5. **Previews.** Deezer first (free, no key), Apple as fallback, cached in `data/covers-cache.json`. Deezer preview links expire, so `/api/preview/:id` fetches a fresh one and caches the audio in `data/audio-cache/`. Previews are served same origin so the deck's VU meters can read the signal.

`GET /api/credits/status` shows sync and matching progress.

## Booking
Rates live in `config/studio.json` as `rateCents` (e.g. `60000` for $600). While they are `null`, labels show `[$RATE]` and checkout runs in preview mode. Set `STRIPE_SECRET_KEY` and the rates to take real payments, and add the webhook in Stripe:

- Endpoint: `https://YOUR-DOMAIN/api/stripe/webhook`
- Event: `checkout.session.completed`
- Secret: `STRIPE_WEBHOOK_SECRET`

Deposits mark a booking `deposit_paid` in `data/bookings.json`. Create the balance payment link with `POST /api/booking/{bookingId}/balance` once the client approves the final mix. A booking counts toward loyalty when it is paid in full.

Also set `intake.dropboxUrl` in `config/studio.json` to your Dropbox file request link.

## Loyalty
Ten bookings paid in full open a 30 day window with 3 projects at 25% off service rates (`config/studio.json → loyalty`). Progress is stored in `data/clients.json`, keyed by billing email, and applied privately at checkout. There is no public lookup.

## Twitch
With `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`, live status and viewer count come from the Helix API. Without them, use the "Preview live state" switch in the Live page to test the on air layout (hidden in production unless `ALLOW_STREAM_SIMULATION=1`).

## Hero image
`config/studio.json → heroImage`. Currently the studio room photo; drop a portrait into `public/assets/` and point this at it.
