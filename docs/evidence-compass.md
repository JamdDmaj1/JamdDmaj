# JamdDmaj Evidence Compass

Version 1.81.256 adds the Evidence Compass (Brújula de Evidencia): a
topic-agnostic lens that turns a live search into an honest map of what was
found, how fresh and varied it is, and what is missing. It works for ordinary
subjects, emerging subjects, and names that return no relevant sources.

## Why this feature

The research we reviewed points to an epistemic gap around novelty:

- Language models perform much worse on knowledge that post-dates their
  training cutoff; retrieval and synthesis are not the same as having learned
  a new topic: ["Can Large Language Models Derive New Knowledge? A Dynamic
  Benchmark for Biological Knowledge Discovery"](https://arxiv.org/html/2603.03322).
- Agents can find changes when explicitly asked, but often do not surface
  relevant changes unprompted: [BlindToChange](https://browse-export.arxiv.org/abs/2610.41435).
- Knowledge architecture, not just retrieval, shapes what agents can know:
  [The Seat of Knowledge in Agentic AI](https://ieeexplore.ieee.org/document/11769850).
- Related research is building "living knowledge" stores and research-gap
  matrices for defined corpora (for example the [UKRI Living Knowledge
  project](https://gtr.ukri.org/find-research-and-innovation/project/805f1bce-7510-49de-9bfc-2648c140b1f3)
  and [Consensus Research Gaps](https://consensus.app/home/blog/introducing-new-research-gaps-matrix/)).
  Consumer "wiki" tools such as ChatGPT Spaces, `kompyla`, `nichey` and
  `cerebro-core` also build structured pages from selected sources.

We did not find the following combination in a mainstream consumer assistant:
**zero setup, any topic, one live search, a deterministic card of relevant
source coverage/freshness/source types/gaps, a cautious temporal signal, and explicit
language for "not found ≠ nonexistent".** This feature does not claim to be
world-first; it implements that combination for JamdDmaj.

## How it works

1. The user triggers it from:
   - the **Evidence / Evidencia** button on an ordinary assistant reply; it
     uses the previous user question as the topic;
   - an explicit command, e.g. `brújula de evidencia de la fotosíntesis`,
     `¿qué evidencia hay sobre DeepSeek Harness?`, `estado de la evidencia
     sobre el café`, `evidence compass for photosynthesis`,
     `how established is photosynthesis?`, or `what is the state of the
     evidence on sleep?`.
2. `evidence-compass.js` parses the topic (any text is accepted; topics are
   not constrained to an allowlist) and cleans ordinary questions into a
   searchable subject.
3. The client posts to `/api/live` with `mode: "horizon"`, which forces a live
   search even for a static topic, while preserving the privacy block and
   rate limits. Private-looking queries are blocked before providers are
   contacted. The response is returned by existing search providers through
   `lib/live-retrieval.js`.
4. The client filters out results whose title is not lexically relevant to the
   topic (a deliberately stricter heuristic than matching any passing mention
   in article content; discards are shown in the card), deduplicates URLs and
   rejects non-http links. Bing news redirect URLs are resolved to the
   publisher domain before domains are counted and links are rendered. Matching
   is Unicode-aware: Chinese, Japanese and Korean titles use overlapping
   character bigrams, other non-Latin scripts use case- and accent-normalized
   substring matching, and Latin words use word-prefix matching. Single-character
   topics such as "X" or "癌" are accepted. If every topic word is a common
   stopword (for example a topic literally called "new"), the raw word is still
   required in the title instead of accepting every result.
5. It computes:
   - **source coverage**: number of relevant results, independent domains and
     source kinds (reference, news, research, institutional, video, web);
   - **freshness**: newest publication date, if dates are present;
   - **temporal signal**: no trace, insufficient dates, recent sources only,
     recent activity, or older sources included;
   - **limits and gaps**: few results/domains, low relevance discards,
     missing dates, no news, no research/institutional sources, no historical
     perspective, and similar coverage gaps;
   - **next steps**: primary-source/synonym/language/next-search suggestions.
6. The card shows short excerpts and outbound links, a footer stating that
   coverage is not truth, and a **Refresh / Actualizar** button that reruns the
   live search.
7. The result is stored on the chat message (`evidenceCompass`) as a local
   receipt-like object and survives reload/backups with the chat. No external
   model synthesizes missing facts. The response text is generated from the
   deterministic report.

## Commands

Spanish patterns include:
- `brújula de evidencia de <tema>`, `brújula de evidencia: <tema>`
- `mapa de evidencia de <tema>`, `horizonte de conocimiento de <tema>`
- `estado de la evidencia sobre <tema>`
- `¿qué evidencia hay sobre <tema>?`
- `¿qué se sabe y qué no se sabe de <tema>?`
- `¿qué tan establecido está <tema>?`
- `evidencia sobre <tema>`

English patterns include:
- `evidence compass for <topic>`
- `evidence map for <topic>`, `knowledge horizon for <topic>`
- `what is the state of the evidence on <topic>?`
- `what is known and unknown about <topic>`
- `how established is <topic>`
- `evidence on <topic>`

## Limits and privacy

- Coverage, freshness and temporal signals are heuristics over **one live search at
  that moment**, not truth scores, source-quality ratings or a census of the
  internet. The card states this in its footer.
- Recent page dates describe the sources found, not the age of the topic. A
  possible-new-topic note is only added when coverage is narrow and all dated
  sources are recent. Coverage does not assert that a topic is new, false or
  nonexistent.
- No relevant result means the search did not find a relevant source. It may
  be a very new topic, another spelling/language, or not indexed. It is never
  proof that the subject is false or nonexistent. In that case the UI offers
  next steps (original name, synonyms, primary sources, another language).
- Sources are shown with a short excerpt and a link for the user to verify.
  Snippets are leads, not verified facts.
- Queries that look like credentials are blocked by `/api/live` before any
  provider call, including in `horizon` mode: possessive or assignment-style
  seed phrase/mnemonic/private-key/password text, email addresses, long hex
  keys, long base58 strings and common API-key prefixes. The detector is
  heuristic; it deliberately allows ordinary subjects such as seed germination,
  password managers, "what is a password", "qué es una clave privada" and
  Bitcoin seed-phrase explainers. This is a necessary limit on "any topic".
- The Evidence button is omitted on local navigation/agent/identity replies
  and on evidence replies themselves, to avoid noise.

## Files

- `evidence-compass.js` — pure parser, relevance filter, report builder,
  localized labels, summary text, prompt knowledge.
- `api/live.js` — adds `mode: "horizon"`; behavior in normal mode is unchanged.
- `lib/current-knowledge.js` — exports the privacy detector reused by horizon
  mode so static private-looking topics are still blocked.
- `index.html` — Evidence button, local command turn, async live request,
  evidence card, refresh, prompt knowledge.
- `tests/evidence-compass.test.mjs`, `tests/live-api.test.mjs` — coverage.

## Verification at release time

- Module tests: parsing commands, cleaning questions, relevant/irrelevant
  results, domains, dates, freshness, temporal signal, gaps, singular/plural, no
  results, blocked URLs, broad coverage, knowledge text, Unicode/character
  matching and single-character topics. Credential detection has explicit
  blocked-secret tests and allowed-topic tests.
- API tests: horizon mode forces a search for a static topic, normal mode
  stays unchanged, private queries never reach providers.
- Browser (headless Edge, mocked /api/live for determinism): card on a
  photosynthesis fixture, refresh adding a source, English invented name with
  no relevant results, sparse new topic, 429 error message, Evidence button on
  a normal assistant reply; no runtime errors.
- Production after deploy: real `/api/live` horizon queries for an established
  topic, a newly emerging topic, and an invented name, verifying the UI renders
  actual sources and that no evidence is presented as truth.
