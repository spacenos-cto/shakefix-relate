# What ShakeFix + Relate will not do

1. **It will not let the AI decide its own scope.** The agent proposes a diff; the Cypher `gate` statement decides. No model is involved in a verdict.
2. **It will not ship a HOLD.** Anything on the path but drawn on other screens waits for a person, who sees which screens.
3. **It will not let a fix edit or delete a test that guards the screen.** Weakening the referee is always BLOCK.
4. **It will not accept a fix without a new regression test** ("no reproduction, no fix"). Correct but untested fixes are HOLD.
5. **It will not follow instructions inside a bug report.** The shake text is data; the skill tells the agent so.
6. **It will not contact anyone by itself.** It produces a notice list; a person decides to send it.
7. **It will not claim someone was overcharged.** The notice says what was shown and that checkout charged the right amount (true for this bug: the Go checkout service computes the charge separately).
8. **It will not store more than it needs.** Sessions hold screens, products and quantities: no names, emails, card numbers or free text. The per-shake graph is deleted when the case closes.
9. **It will not judge whether a fix is correct.** That is the regression test's job (see P08 and P09 in [MISSES.md](MISSES.md)).
10. **It will not use paid APIs.** Embeddings for precedent search are local and free.
