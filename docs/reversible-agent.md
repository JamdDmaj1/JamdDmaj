# JamdDmaj Reversible Agent

Version 1.81.253 introduces a reversible agent for safe settings changes in
JamdDmaj AI. A user can ask in English or Spanish for a supported change, review
a before → after preview, confirm it, and later undo it from a receipt or the
local AI changes history. Nothing changes before an explicit confirmation.

## Why this feature

Research and adjacent products point to a gap between what agents can do and
what users can understand, limit and reverse:

- **Preview and approval** are recurring requirements for agentic interfaces:
  ["Before It Acts: A Scoping Review of Preview and Approval in Agentic AI Interfaces"](https://zenodo.org/records/23214950/files/Before_It_Acts%20Preprint.pdf?download=1).
- Users need to reconstruct **what a computer-use agent did, why, and whether
  anything needs to be rolled back**: ["What Did It Actually Do?": Understanding
  Risk Awareness and Traceability for Computer-Use Agents](https://arxiv.org/html/2603.28551v2).
- Consumer assistants still offer coarse memory/context controls: [Privacy
  Control in Conversational LLM Platforms (CHI 2026)](https://dl.acm.org/doi/10.1145/3772318.3791054).
- Preview/undo for AI changes exists in adjacent settings such as [WooCommerce
  AI review and undo](https://woocommerce.com/document/woocommerce-ai/review-and-undo/)
  and [Sarcio](https://wordpress.org/plugins/sarcio/); action-passport tooling
  exists for developers, for example [Kepil](https://pypi.org/project/kepil/0.3.0/).
- Explainable RAG prototypes explore counterfactual evidence panels
  ([CityCopilot-X](https://xplorestaging.ieee.org/document/11395791)).

We did not find this complete pattern in a mainstream consumer AI assistant
for its own local settings: a strict allowlist, natural-language intent,
before/after preview, explicit consent, an undoable receipt, a local history
and conflict-aware undo. The feature does not claim worldwide priority; it
implements that pattern end to end for JamdDmaj and this build's verified
controls.

## What can be changed

Fifteen reversible settings are allowlisted. Current values come from the app's
saved settings, and only UI values that actually exist in this build are
accepted.

| Group | Settings |
| --- | --- |
| Voice | Voice mode (`autoSpeak`), immediate voice (`voiceStreaming`), hands-free interruption (`voiceBargeIn`), noise protection (`voiceWakeRequired`), voice (`voiceName`), voice style (`voiceStyle`), voice language (`speechLanguage`) |
| Responses | Response length (`responseLength`), creativity (`creativity`), AI personality (`personality`) |
| Appearance | Theme (`themeMode`), background (`background`), interface font (`font`), compact chat layout (`compact`), interface animations (`animations`) |

Explicitly **not** changeable by this layer: paid live web search, paid image
generation, API keys, model names, custom instructions, colors, sliders,
avatars, memory entries, accounts, passwords, wallets, trading, signing,
sending, authorization, backups, exports, deletions or any financial action.
Questions, negations, ambiguous values, unsupported settings and compound
commands that mix unrelated actions are rejected by the local parser.

## User flow

1. The user says (or types) something like:
   - `pon el tema en oscuro`
   - `desactiva la protección de ruido`
   - `cambia la voz a Emma`
   - `change the theme to dark`
   - `turn off noise protection`
2. A proposal card appears with `label: before → after`. No setting is changed.
3. The user presses **Apply** / **Aplicar**, or replies clearly `sí` / `yes`.
   A negative reply cancels.
4. Only then is the allowlisted setting applied. The card becomes a receipt
   with **Undo** / **Deshacer** and the action enters the local history.
5. The user can undo via the receipt, via
   `Settings → AI → AI changes → Undo`, or with `deshaz el último cambio` /
   `undo the last change`.
6. If the same setting was changed by the user after the agent's receipt,
   undo refuses to overwrite that newer value. The receipt stays applied.

The history and receipts are local to the browser profile. The AI changes log
is included in full backups; restoring an older backup without that field
clears the old history instead of leaving orphan receipts.

## Architecture

- `agent-actions.js` — pure data and deterministic parser:
  allowlist, bilingual aliases, strict verb/grammar matching, labels,
  confirmation / undo / activity intent detection and prompt knowledge.
  It has no settings or DOM access.
- `index.html` — the only code that reads and writes `settings`:
  proposal messages (`message.agentProposal`), receipt rendering,
  atomic setting application, rollback on failed verification, audit log
  (`jamdV1AgentChanges`), conflict-aware undo, activity dialog, backup support,
  and prompt knowledge injection.
- The local turn resolver runs before the model/login path, so a supported
  change never costs a model turn and works without a cloud chat session.
  If the module or local resolver is absent, text falls back to the previous
  assistant behavior.
- Voice and typed input share the same `sendMessage` path. Spoken proposals
  use the existing speech-reply pipeline; a clear voice yes/no confirms or
  cancels. The built-in phone UI could not be exercised over USB debugging;
  browser verification covers the same input path.
- Voice-mode and wake-protection changes reuse the app's existing
  `setVoiceConversationEnabled` flow and roll back if the resulting value does
  not verify (for example, a browser without speech recognition).
- A before value that no longer matches the current setting invalidates the
  proposal instead of overwriting a newer value.
- All UI text is inserted with `textContent`/DOM APIs. No model output is
  interpreted as an action; the deterministic allowlist is the only source of
  mutation.

## Verification

At release time the implementation was checked with:

- module tests for allowlist coverage, bilingual parsing, strict rejection of
  questions/ambiguous values/compound actions, confirmation/undo/activity
  detection and prompt knowledge;
- static wiring tests for chat, receipts, history and backup;
- targeted existing suites (catalog, product guide, chat-session recovery,
  command center, voice, Discover, release order);
- real headless Edge/CDP sessions against the built app: pending → apply →
  undo, typed yes/no, no-op, activity dialog, nested Settings dialog, English
  commands, reload persistence, applying and undoing after reload, conflict
  refusal, and no runtime errors.
