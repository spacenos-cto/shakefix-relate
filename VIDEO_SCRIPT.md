# Demo video (1:59): what's on screen and what's said

Built with HyperFrames (HTML rendered to video) from real captures of the browser view, the real code and the real results. Narration by an ElevenLabs voice; captions carry every key line, so it also works on mute. Sound effects: Pixabay content licence.

| Time | On screen | Narration |
|---|---|---|
| 0:00–0:11 | A phone with the shop's cart: $350.95 for a $349.95 telescope; the wrong price is struck; the phone shakes; "Shake to report" slides up. *(Phone screen illustrated; the shop and its code are real.)* | A shopper opens her cart. The telescope costs three hundred forty-nine ninety-five, but her cart says three-fifty ninety-five. So she shakes her phone. |
| 0:11–0:19 | The real line in `CartItem.tsx`: `Math.floor` struck, `Math.ceil` typed in | The cause is one word in the shop's real code. Floor became ceiling, and every price with cents now shows a dollar too much. |
| 0:19–0:26 | Ink field: "Most people never report it." / "And the AI fixing it can touch anything." | Most people never report a bug like this. They just leave. And the AI agent fixing it could change anything it likes. |
| 0:26–0:33 | The browser view's hero, then a push into her shake report | This is ShakeFix plus Relate. Her one shake becomes its own small, throwaway graph. |
| 0:33–0:49 | The camera travels the real scope graph: screen → CartDetail → CartItems → CartItem → ProductPrice (shared with 3 screens), then the blocked row | It starts at the screen she saw, and follows every component down to the line she pointed at. That path is all a fix may touch. A file other screens share needs a person's approval. Everything else the agent tries is blocked, and the graph shows why. |
| 0:49–1:06 | The gate table → P03 detail (HOLD, 3 screens) → "No gate 4 / Relate graph gate 0 / 12/12" | The agent proposes twelve fixes, and a single Cypher query judges each one. This fix passes its own test, yet it would show wrong prices on three other screens. So it waits for a person. Without a gate, four harmful fixes ship. With the graph, none. |
| 1:06–1:25 | 4,000 session cells; the 1,450 real victim sessions light up in the order they saw the bug; the count lands; then the found-vs-truth bars | Then the question nobody asks: who else saw it, and said nothing? One query joins the code to every session's build and screens. Fourteen hundred and fifty people. None missed, in under a second. A log search raises hundreds of false alarms, and looking for people like the reporter misses most of them. |
| 1:25–1:33 | A real notice from the run; the counter to 1,450 notices | Each of them gets a plain notice: what they saw, the right price, and that checkout never charged them extra. |
| 1:33–1:51 | "WHY RELATE · 78 ms, a whole graph per bug report"; then the real agent run: Agent alone (HOLD) next to Agent + Relate graph (ALLOW, first check) | Why Relate? Every bug report gets its own graph, built and deleted in under a tenth of a second, with no server. A real agent, alone, wandered and skipped the test. With the graph, it stayed on the path, added a test, and passed first time. |
| 1:51–1:59 | `npm ci; npm run proof`, then the end card with the repo URL | One command. No server, no API keys. Built on Relate, and it runs right in your browser. |

Every number on screen comes from `results/` and `agent-run/` in this repository. Sessions are labelled as simulated on screen.
