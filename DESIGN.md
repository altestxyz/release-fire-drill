# DESIGN.md: Release Fire Drill

Written in the [DESIGN.md format](https://github.com/google-labs-code/design.md) so AI coding agents can keep the UI consistent.
Approach borrowed from dark developer-tool consoles (near-black page, charcoal cards, thin borders, little colour);
no other product's brand colours, fonts or names are used. Tokens live in `src/index.css`.

## 1. Visual theme and atmosphere
A calm, dark operations console for a tense moment. Colour is reserved for status, so GO, HOLD and broken links stand out at a glance.

## 2. Colour palette and roles
| Role | Token | Value |
|---|---|---|
| Page | `--bg` | #0b0f16 |
| Card | `--surface` | #121822 |
| Raised | `--surface-2/3` | #161d29 / #1c2433 |
| Border | `--line` | #242c3b |
| Text / secondary / muted | `--ink`, `--ink-2`, `--ink-3` | #e8ecf3 / #b6c0d0 / #8e9ab0 |
| Link | `--link` | #8ab4ff |
| GO / fine | `--green` | #5fd39a on rgba tint |
| Risk | `--amber` | #f2bd5c on rgba tint |
| HOLD / broken | `--red` | #ff8f85 on rgba tint; HOLD banner #4a1a1c with #f6e9e8 text |
| Drill accent | `--accent` | #ff8a4c, only the logo, drill top line and AWS tags |

Every text pairing is at least 6:1 contrast.

## 3. Typography
Inter (system fallback) for text; a monospace for ids, timings and AWS tags. Verdict word 4rem/800; page title 2rem/700; section 1rem/650; body 15px.

## 4. Components
Verdict hero with a 4px status edge and tally bar; panels with 1px borders and 12px radius; signal cards with a 3px status edge, stop-the-line and simulated pills; drill chain as numbered tiles; primary button light on dark, secondary outlined.

## 5. Layout
Inverted pyramid: verdict and top three reasons, then the fire drill, briefing and next safe time, roll call, the 18 signals, the forecast. Max width 1160px.

## 6. Depth
Borders over shadows; one soft shadow on cards.

## 7. Do and don't
Do label anything simulated. Do link every reason to evidence. Don't use colour for decoration. Don't show personal names from Slack.

## 8. Responsive
Below 760px: verdict first, one column, smaller forecast squares, no sideways scroll.

## 9. Agent prompt guide
"Use the tokens in src/index.css; status colours only for status; keep the inverted-pyramid order; every new card needs a receipt link or a simulated label."
