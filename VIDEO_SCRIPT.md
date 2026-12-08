# Video script (1:55, mute-proof)

Record with your own voice and free tools (OBS or Windows Game Bar + Clipchamp). Every key line is also an on-screen caption, so it works on mute. Screens: terminal (`npm run proof`), browser (`npm run view`), README.

| Time | On screen | Caption (big, bottom third) | Voice |
|---|---|---|---|
| 0:00–0:08 | Phone mock: cart line "$350.95", product "$349.95". Hand shakes phone. | **One shake. $1 too much on a telescope.** | "A shopper sees the wrong price. She shakes her phone. That's the whole bug report." |
| 0:08–0:18 | `fixtures/bug.diff`: `Math.floor` → `Math.ceil` in the real OpenTelemetry Astronomy Shop | **Real shop. Real code. One token broke it.** | "This is the OpenTelemetry demo shop, with one real one-token bug in its cart." |
| 0:18–0:35 | Browser view, section 1: the chain `cart/index.tsx → CartDetail → CartItems → CartItem → ProductPrice (shared with 3 screens)` | **Each shake gets its own Relate graph: screen → component → files → tests** | "ShakeFix builds a throwaway Relate graph for this one shake: what she saw, down to the functions and tests behind it." |
| 0:35–1:00 | Section 2 table; click P03, show HOLD + "also drawn on /product, /cart/checkout, /". Then click P07: BLOCK with path. | **AI proposes. The graph decides. A human approves.** / **12 of 12 verdicts match labels written first** | "An agent proposes twelve fixes. The graph allows what's on her path, blocks what isn't, and sends shared code to a human. This one passes the test but would break prices on three other screens. Without the gate, four harmful fixes ship." |
| 1:00–1:25 | Section 3: big **1,450**; table: log search 805 false alarms; same-as-reporter 25% recall | **1 shake found 1,450 silent victims. 0 missed. Under a second.** | "Then the question nobody asks: who else saw it and said nothing? One Cypher statement joins the code to every session's build and screens. Fourteen hundred and fifty people. Zero missed, against ground truth." |
| 1:25–1:38 | Section 4: precedent row #3521 | **Vector search + traversal, one statement: the fix that wrote this line** | "Vector search plus traversal finds the real past fix that wrote this exact line." |
| 1:38–1:50 | Terminal: `npm ci; npm run proof` finishing; `shakes/shake-1.cypher deleted` | **One command. No server. No keys. Runs in your browser too.** | "One command, no server, no API keys. Relate runs in-process, and in the browser." |
| 1:50–1:55 | README top table | **Misses published: the gate blocked 6 of 10 real human fixes. See MISSES.md** | "And we publish what it gets wrong." |

Checklist: under 2:00; captions on every line; no music needed; no AI-generated voice; show the repo URL on the last frame.
