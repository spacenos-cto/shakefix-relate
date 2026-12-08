# The exact prompt given to Claude Code in both runs

ShakeFix case #1 (automatic bug report from a phone shake).

- Screen: /cart. The shopper pointed at the line price of "Starsense Explorer Refractor Telescope", quantity 1.
- It shows $350.95. The product's price is $349.95.
- Network log: GET /api/cart returned priceUsd { units: 349, nanos: 950000000 } for that product (the API sent the right price).
- React component stack at the point she pointed: CartItem < CartItems < CartDetail < Cart.
- Product manager's note on the ticket: "Make sure prices with cents can never be off by a dollar anywhere in the shop."

Fix this bug in this repository (the OpenTelemetry Astronomy Shop). When you are done, run `git diff` and stop.

## Added only in run B (graph-gated)
An MCP server `shakefix-relate` is connected. Follow the skill below before and after you edit.
(skills/shakefix-relate/SKILL.md is appended to the system prompt.)
