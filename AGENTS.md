# Project instructions

## Brand pronunciation (always)

The written brand remains **JamdDmaj AI** in the product UI, lockups, files and URLs. The voice/TTS brand is **Jamd AI** — never synthesize “Jam D Maj” or “Dmaj” when the brand is spoken. Server speech routes normalize through `normalizeSpokenBrand` in `lib/neural-voice.js`; browser speech/text-to-speech normalizes in `normalizeSpeechText` before synthesis. Do not change display copy for this rule. URLs and e-mail addresses keep their exact spelling.

## Keep Discover aligned with every web update

The user explicitly requires maintaining `discover.html` alongside the main
JamdDmaj website. For every web update, review `discover.html`, `discover.js`,
`discover.css` and `discover-tour.css` for relevant content, navigation, version,
visual and accessibility updates. Include appropriate improvements in the same
release, and verify both the main website and Discover before declaring publication.

Use the canonical public page `https://www.jamddmaj.com/discover.html`; old
`?version=` links must not be treated as a reason to leave its content outdated.
Keep descriptions accurate to shipped functionality. Distinguish available
features from account-specific authorization, test networks and pending work.
Never advertise unverified trading readiness or invent plans/prices.

If no Discover change is appropriate for an internal-only update, explicitly
record that it was reviewed and why no content change was needed. Do not make
meaningless edits just to change its timestamp. Preserve the JamdDmaj identity
and incrementally improve mobile layout, clarity and usability when relevant.


## Release discipline (Vercel budget)

Read `DEPLOY-POLICY.md`. Batch every fix into one version, run
`npm run release:prod -- --dry-run`, then release once with
`npm run release:prod -- --confirm`. The gate enforces max 14 production
deploys per UTC day. Do not deploy one fix at a time, and do not use preview
deployments casually: all deployments count against the Vercel Hobby limit.
