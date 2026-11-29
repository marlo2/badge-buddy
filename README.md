# Badge Buddy

An ad-free web app for the round **E87 / L8** Bluetooth photo badge (the one that ships with the ZRun app).
Send today's National Days card, a photo, an animated GIF or text to the badge straight from Chrome on Android. No app, no account.

**Open it:** https://marlo2.github.io/badge-buddy/

1. Close ZRun and toggle your phone's Bluetooth off and on.
2. Press the badge's Bluetooth button so it shows *Pairing mode*.
3. Pick a photo, GIF or text and tap **Send to badge**, then choose **E87**.

Works in Chrome/Edge on Android, Windows, Mac, Linux and ChromeOS. iPhone and iPad browsers don't support Web Bluetooth;
on iPhone use the free Bluefy browser app.

**Install it like an app:** Android: tap *Install* at the top of the page (or Chrome ⋮ → Add to Home screen).
iPhone/iPad: Share → Add to Home Screen. It opens full-screen and works offline (except National Days, which need the API).

## Today card
The **Today** tab shows the date, a couple of that day's National Days and "Celebrate Every Day".
National Days load live from the NDC API using a key entered under Badge settings. The key stays in that
browser only; no key or calendar data is stored in this repository.

Each National Day gets its own card with a matching graphic, rotating on the badge (or all on one card).
Graphics are [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0), chosen by keyword in `scripts/build-art.mjs`;
run `node scripts/build-art.mjs` after editing the keyword list.

## Show
The **Show** tab strings screens together with crossfades: Today (date), National Days, a Name screen,
Photos, Text and a Celebrate Every Day finale. Reorder, remove and set seconds per screen. Plays at 3 fps.

## Credits
The Bluetooth protocol code (`src/lib/e87-protocol.ts`, `src/jl-auth.ts`, `src/avi-builder.ts`) comes from
[AuraCast](https://github.com/Manaiakalani/auracast), built on the reverse-engineering work in
[hybridherbst/web-bluetooth-e87](https://github.com/hybridherbst/web-bluetooth-e87). MIT licensed; see `LICENSE-auracast`.
One small change: `connectE87` accepts a remembered device so you aren't shown the picker on every send.

## Develop
    npm install
    npx vite build        # single-file output in dist/index.html
    npx tsx tests/auth.test.ts
    python3 tests/run.py    # end-to-end test against a simulated badge (needs Playwright + Chrome)
    python3 tests/audit.py  # full feature audit (33 checks); needs a local tests/fixtures.local.json
