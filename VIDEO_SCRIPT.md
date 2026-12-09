# Demo video (1:59): what's on screen and what's said

The health opening is an illustration; every measured result in the film comes from the open-source shop run.

Built with HyperFrames (HTML rendered to video) from real captures of the browser view, the real code and the real results. Narration by an ElevenLabs voice; captions carry every key line, so it also works on mute. Sound effects: Pixabay content licence.

| Time | On screen | Narration |
|---|---|---|
| 0:00–0:12 | "Margaret, 78." Her pharmacy app shows Levothyroxine "50 mg"; the bottle reads "50 mcg"; "A thousand times less"; she shakes the phone. *(Illustration: a real class of medication error.)* | Margaret is seventy-eight. Her pharmacy app says her thyroid pill is fifty milligrams. The bottle says fifty micrograms, a thousand times less. So she shakes her phone. |
| 0:12–0:23 | "Shake to report" slides up; "Most people never report it." / "Patient data isn't public." / the phone screen changes to the real shop's cart ($350.95 struck): "So we proved it on a real open-source shop." | Most people never report a slip like this. Patient data isn't public, so we proved our fix on a real open-source shop, with the same kind of one-word bug. |
| 0:23–0:31 | The real line in `CartItem.tsx`: `Math.floor` struck, `Math.ceil` typed in | The cause is one word in the shop's real code. Floor became ceiling, and every price with cents now shows a dollar too much. |
| 0:31–0:38 | The browser view's hero, then a push into her shake report | This is ShakeFix plus Relate. Her one shake becomes its own small, throwaway graph. |
| 0:38–0:54 | The camera travels the real scope graph: screen → CartDetail → CartItems → CartItem → ProductPrice (shared with 3 screens), then the blocked row | It starts at the screen she saw, and follows every component down to the line she pointed at. That path is all a fix may touch. A file other screens share needs a person's approval. Everything else the agent tries is blocked, and the graph shows why. |
| 0:54–1:11 | The gate table → P03 detail (HOLD, 3 screens) → "No gate 4 / Relate graph gate 0 / 12/12" | The agent proposes twelve fixes, and a single Cypher query judges each one. This fix passes its own test, yet it would show wrong prices on three other screens. So it waits for a person. Without a gate, four harmful fixes ship. With the graph, none. |
| 1:11–1:30 | 4,000 session cells; the 1,450 real victim sessions light up in the order they saw the bug; the count lands; then the found-vs-truth bars | Then the question nobody asks: who else saw it, and said nothing? One query joins the code to every session's build and screens. Fourteen hundred and fifty people. None missed, in under a second. A log search raises hundreds of false alarms, and looking for people like the reporter misses most of them. |
| 1:30–1:48 | "WHY RELATE · 78 ms, a whole graph per bug report"; then the real agent run: Agent alone (HOLD) next to Agent + Relate graph (ALLOW, first check) | Why Relate? Every bug report gets its own graph, built and deleted in under a tenth of a second, with no server. A real agent, alone, wandered and skipped the test. With the graph, it stayed on the path, added a test, and passed first time. |
| 1:48–1:59 | Margaret's app now shows "50 mcg ✓" and "Fixed. Is it right now?"; "Everyone else who saw it is told."; `npm ci; npm run proof`; end card | For Margaret, the fix stays on her screen, and everyone else who saw it gets told. One command. No server. Built on Relate. |

Every number on screen comes from `results/` and `agent-run/` in this repository. Sessions are labelled as simulated on screen.
