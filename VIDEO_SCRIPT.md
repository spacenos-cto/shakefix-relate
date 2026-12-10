# Demo video: what's on screen and what's said

## Re-cut v2 (voiced 10 Dec, not used): lead with the people

We kept the published Margaret cut: the story is the stronger hook. The two v2 voice lines are saved in `video/film/assets/vo/open.mp3` and `end.mp3`.

Only the first 23 seconds and the last 12 change. Everything from 0:23 to 1:47 stays as published, with "she" / "her" read as the shopper. Every number is unchanged and comes from `results/` and `agent-run/`.

| Time | On screen | Narration |
|---|---|---|
| 0:00–0:10 | The real shop's cart line: Starsense telescope **$350.95** (should be $349.95), circled red. The phone shakes. Cut to 4,000 session cells; 1,450 light up; "**1,450 others saw this. 0 missed.**" | One shopper sees the wrong price and shakes her phone. Fourteen hundred and fifty other people saw the same price and said nothing. ShakeFix found every one of them. |
| 0:10–0:23 | Title card: "**Blast-radius tools ask which files. ShakeFix asks which people.**" Small line: "Swap the price for a dose (50 mg shown, 50 mcg meant), and it's dangerous." Then "Proved on a real open-source shop: OpenTelemetry Astronomy Shop" | Blast-radius tools ask which files a fix touches. ShakeFix asks which people a bug touched. Swap the price for a dose, and that question matters. We proved it on a real open-source shop, with a one-word bug. |
| 0:23–1:47 | Unchanged (scope graph, gate, victims, why Relate, runs where fixes happen) | Unchanged |
| 1:47–1:59 | The cart now shows "$349.95 ✓"; "Everyone else who saw it is told."; `npx github:spacenos-cto/shakefix-relate scan`; end card with the live site URL | The fix stays on her screen, and the fourteen hundred and fifty others get told. One command. No server. Built on Relate. |

**What has to be re-recorded:** two voice lines (0:00–0:23 and 1:47–1:59, about 30 seconds of speech in total), plus the opening and closing scenes in the HyperFrames project (`video/film/compositions/h1.html`, `h2.html` and `s10.html` (end card)). No new voice will be generated with ElevenLabs without your explicit yes, with credits and the INR cost stated first. A free option is to record the two lines yourself.

## Published cut (1:59, on YouTube now)

The health opening is an illustration; every measured result in the film comes from the open-source shop run.

Built with HyperFrames (HTML rendered to video) from real captures of the browser view, the real code and the real results. Narration by an ElevenLabs voice; captions carry every key line, so it also works on mute. Sound effects: Pixabay content licence.

| Time | On screen | Narration |
|---|---|---|
| 0:00–0:12 | "Margaret, 78." Her pharmacy app shows Levothyroxine "50 mg"; the bottle reads "50 mcg"; "A thousand times less"; she shakes the phone. *(Illustration: a real class of medication error.)* | Margaret is seventy-eight. Her pharmacy app says her thyroid pill is fifty milligrams. The bottle says fifty micrograms, a thousand times less. So she shakes her phone. |
| 0:12–0:23 | "Shake to report" slides up; "Most people never report it." / "Patient data isn't public." / the phone screen changes to the real shop's cart ($350.95 struck): "So we proved it on a real open-source shop." | Most people never report a slip like this. Patient data isn't public, so we proved our fix on a real open-source shop, with the same kind of one-word bug. |
| 0:23–0:30 | The browser view's hero, then a push into her shake report | This is ShakeFix plus Relate. Her one shake becomes its own small, throwaway graph. |
| 0:30–0:46 | The camera travels the real scope graph: screen → CartDetail → CartItems → CartItem → ProductPrice (shared with 3 screens), then the blocked row | It starts at the screen she saw, and follows every component down to the line she pointed at. That path is all a fix may touch. A file other screens share needs a person's approval. Everything else the agent tries is blocked, and the graph shows why. |
| 0:46–1:03 | The gate table → P03 detail (HOLD, 3 screens) → "No gate 4 / Relate graph gate 0 / 12/12" | The agent proposes twelve fixes, and a single Cypher query judges each one. This fix passes its own test, yet it would show wrong prices on three other screens. So it waits for a person. Without a gate, four harmful fixes ship. With the graph, none. |
| 1:03–1:22 | 4,000 session cells; the 1,450 real victim sessions light up in the order they saw the bug; the count lands; then the found-vs-truth bars | Then the question nobody asks: who else saw it, and said nothing? One query joins the code to every session's build and screens. Fourteen hundred and fifty people. None missed, in under a second. A log search raises hundreds of false alarms, and looking for people like the reporter misses most of them. |
| 1:22–1:47 | "WHY RELATE · 78 ms, a whole graph per bug report"; then "It runs where fixes happen" with three cards: one command on any repo (real scan output), every pull request (the real BLOCK comment), inside the coding agent (agent alone HOLD vs agent + graph ALLOW); footnote: also tested on vercel/commerce | Why Relate? Every bug report gets its own graph, built and thrown away in under a tenth of a second, with no server. So it runs where fixes happen. Point it at any Next.js or React repo with one command. Every pull request gets a verdict. And a real coding agent, given the graph, stayed on the path, added a test, and passed first time. |
| 1:47–1:59 | Margaret's app now shows "50 mcg ✓" and "Fixed. Is it right now?"; "Everyone else who saw it is told."; `npx github:spacenos-cto/shakefix-relate scan`; end card with the live site URL | For Margaret, the fix stays on her screen, and everyone else who saw it gets told. One command. No server. Built on Relate. |

Every number on screen comes from `results/` and `agent-run/` in this repository. Sessions are labelled as simulated on screen.
