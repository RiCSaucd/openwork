---
name: st-augustine-grocery-deals
description: >
  Find the best grocery deals in St. Augustine, Florida: Publix buy-one-get-one
  (BOGO), Walmart organic sales, plus Aldi, Dollar General, CVS, and Walgreens
  weekly ads. Triggers when the user mentions "St. Augustine grocery deals",
  "Publix BOGO", "Walmart organic deals", "weekly ads St. Augustine", or shopping
  at Publix, Walmart, Aldi, Dollar General, CVS, or Walgreens in St. Augustine.
---

# St. Augustine grocery deals

Build a short, store-by-store shopping plan for St. Augustine, Florida. Default ZIP is **32084**. Also cover **32080** (beach), **32086** (south / US 1), **32092** (west / World Golf Village), and **32095** (Palencia / north).

## When to use

- "What are the Publix BOGOs this week in St. Augustine?"
- "Best organic deals at Walmart"
- Grocery or weekly-ad help for Publix, Walmart, Aldi, Dollar General, CVS, or Walgreens around St. Augustine

## Hunt list

| Store | Hunt for | Effective price |
| --- | --- | --- |
| Publix | Buy one get one (BOGO), including mix-and-match | Ad price ÷ 2 |
| Walmart | Organic: Great Value Organic, Marketside Organic, USDA Organic rollbacks | Sale / rollback price |
| Aldi | Weekly specials, Simply Nature organic, ALDI Finds | Ad price |
| Dollar General | Weekly ad plus DG app digital coupons | Net after coupon |
| CVS | Weekly ad plus ExtraBucks | Ad price − ExtraBucks |
| Walgreens | Weekly ad plus Walgreens Cash | Ad price − Cash |

Store addresses, ZIPs, and official ad URLs live in `stores.json`. Confirm hours and whether a listed location is still open with the retailer's store locator before sending someone out.

## Workflow

1. Resolve ZIP or neighborhood. If the user does not specify, use 32084 and mention the other St. Augustine ZIPs.
2. Fetch **this week's** ads. Do not reuse sample prices as live prices.
   - Publix: [weekly ad](https://www.publix.com/savings/weekly-ad) or [accessible ad](https://accessibleweeklyad.publix.com/) (Florida cycle is Wednesday–Tuesday).
   - Walmart: [deals](https://www.walmart.com/shop/deals) and the store flyer for 190 State Road 16 (32084) and 2101 US 1 South (32086). Prefer organic items.
   - Aldi: [weekly specials](https://www.aldi.us/weekly-specials)
   - Dollar General: [weekly ad](https://www.dollargeneral.com/weekly-ad)
   - CVS: [weekly ad](https://www.cvs.com/weeklyad)
   - Walgreens: [weekly ad](https://www.walgreens.com/weeklyad)
   - Aggregator: [Flipp for 32084](https://flipp.com/en-us/32084/flyers)
3. Extract each deal into JSON with `store`, `item`, `regularPrice`, `salePrice`, `promo` (`bogo` / `bogo_50` / `sale` / `extra_rewards`), `organic`, `rewardsValue` when ExtraBucks or Walgreens Cash apply, `neighborhood`, and `source`.
4. Rank with the bundled script (sample file is fixtures only):

```bash
node .opencode/skills/st-augustine-grocery-deals/scripts/rank-deals.mjs \
  .opencode/skills/st-augustine-grocery-deals/scripts/sample-deals.json \
  --zip 32086 --focus all --markdown
```

Pass a file of **current** ads the same way. `--focus bogo` or `--focus organic` when the user asked for only those.

5. Present the plan in this order: Publix BOGO, Walmart organic, Aldi, Dollar General, CVS, Walgreens, then 1–2 suggested stops in one neighborhood. Use `templates/shopping-plan.md`.
6. Offer to save the plan as a markdown file in the workspace.

## Ranking rules

- Publix BOGO unit price is half the advertised single-item price. Call out buy-two requirements and any limit.
- Walmart organic highlights must be organic. A cheap conventional rollback does not belong there.
- CVS ExtraBucks and Walgreens Cash reduce the net unit price; say the user needs the store app/account.
- Prefer one neighborhood (south, west, north, island) over a five-store city tour unless the user asked to hit every banner.
- If an ad cannot be fetched, say which store is missing. Never invent a sale price.

## Safety

- Do not place orders, fill carts, or use loyalty accounts unless the user asks.
- Do not store membership numbers, payment cards, or coupons codes in the skill.
- Ask before assuming organic-only, brand locks, or dietary restrictions.
- Call out "while supplies last" and per-customer limits.

## Examples

User: "What are the Publix BOGOs in St. Augustine this week?"
→ Fetch the current Publix ad for 32084/32086, list BOGOs with the half-price unit, and name the closest Publix.

User: "Best organic deals at Walmart plus anything good at Aldi."
→ Fetch Walmart and Aldi ads, keep only organic Walmart items in that section, and add Simply Nature / weekly Aldi specials.

User: "Make me a cheap grocery run near the beach."
→ Lock to ZIP 32080 / island neighborhood and rank Publix Sea Colony, Dollar General on A1A, CVS, and Walgreens.
