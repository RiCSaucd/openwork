import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const STORES = new Set(["publix", "walmart", "aldi", "dollar-general", "cvs", "walgreens"]);
const PROMOS = new Set(["bogo", "bogo_50", "sale", "extra_rewards"]);
const NEIGHBORHOODS = new Set(["south", "west", "north", "island"]);
const ZIP_NEIGHBORHOOD = {
  "32080": "island",
  "32084": "west",
  "32086": "south",
  "32092": "west",
  "32095": "north",
};

function round2(value) {
  return Math.round(value * 100) / 100;
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function effectiveUnitPrice(deal) {
  const sale = Number(deal.salePrice);
  if (!Number.isFinite(sale) || sale < 0) {
    throw new Error(`Invalid salePrice for ${deal.item ?? "unknown item"}`);
  }
  if (deal.promo === "bogo") return round2(sale / 2);
  if (deal.promo === "bogo_50") return round2(sale * 0.75);
  if (deal.promo === "extra_rewards") {
    const rewards = Number(deal.rewardsValue ?? 0);
    return round2(Math.max(0, sale - (Number.isFinite(rewards) ? rewards : 0)));
  }
  return round2(sale);
}

export function savingsAmount(deal) {
  const regular = Number(deal.regularPrice);
  if (!Number.isFinite(regular) || regular <= 0) return 0;
  return round2(Math.max(0, regular - effectiveUnitPrice(deal)));
}

export function savingsPercent(deal) {
  const regular = Number(deal.regularPrice);
  if (!Number.isFinite(regular) || regular <= 0) return 0;
  return savingsAmount(deal) / regular;
}

export function scoreDeal(deal, options = {}) {
  const focus = options.focus ?? "all";
  let score = savingsPercent(deal) * 100;
  if (deal.store === "publix" && deal.promo === "bogo") score += 12;
  if (deal.store === "walmart" && deal.organic) score += 18;
  if (deal.store === "aldi" && deal.organic) score += 8;
  if (focus === "organic" && !deal.organic) score -= 40;
  if (focus === "bogo" && deal.promo !== "bogo" && deal.promo !== "bogo_50") score -= 40;
  return round2(score);
}

function asDeal(raw, index) {
  if (!isObject(raw)) return null;
  const store = String(raw.store ?? "").trim();
  const promo = String(raw.promo ?? "sale").trim();
  const item = String(raw.item ?? "").trim();
  const salePrice = Number(raw.salePrice);
  if (!STORES.has(store) || !PROMOS.has(promo) || !item || !Number.isFinite(salePrice)) {
    return null;
  }
  const neighborhood = String(raw.neighborhood ?? "").trim();
  return {
    id: String(raw.id ?? `deal-${index + 1}`),
    store,
    locationId: String(raw.locationId ?? ""),
    item,
    category: String(raw.category ?? ""),
    regularPrice: Number(raw.regularPrice) || salePrice,
    salePrice,
    promo,
    organic: raw.organic === true,
    rewardsValue: Number(raw.rewardsValue) || 0,
    limit: raw.limit == null ? null : Number(raw.limit),
    validThrough: String(raw.validThrough ?? ""),
    source: String(raw.source ?? "weekly-ad"),
    neighborhood: NEIGHBORHOODS.has(neighborhood) ? neighborhood : "",
  };
}

export function normalizeDeals(rawDeals) {
  if (!Array.isArray(rawDeals)) {
    throw new Error("Deals must be an array");
  }
  const deals = [];
  const skipped = [];
  rawDeals.forEach((raw, index) => {
    const deal = asDeal(raw, index);
    if (!deal) {
      skipped.push(index);
      return;
    }
    deals.push({
      ...deal,
      unitPrice: effectiveUnitPrice(deal),
      savings: savingsAmount(deal),
      savingsPercent: round2(savingsPercent(deal) * 100),
    });
  });
  return { deals, skipped };
}

function byScoreThenSavings(options) {
  return (left, right) => {
    const scoreDelta = scoreDeal(right, options) - scoreDeal(left, options);
    if (scoreDelta !== 0) return scoreDelta;
    return right.savings - left.savings;
  };
}

function take(deals, limit) {
  return deals.slice(0, limit);
}

export function neighborhoodForZip(zip) {
  return ZIP_NEIGHBORHOOD[String(zip)] ?? "south";
}

export function rankDeals(rawDeals, options = {}) {
  const limit = Number(options.limit) > 0 ? Number(options.limit) : 8;
  const zip = String(options.zip ?? "32084");
  const focus = options.focus ?? "all";
  const { deals, skipped } = normalizeDeals(rawDeals);
  const ranked = [...deals].sort(byScoreThenSavings({ focus }));
  const highlights = {
    publixBogo: take(
      ranked.filter((deal) => deal.store === "publix" && (deal.promo === "bogo" || deal.promo === "bogo_50")),
      limit,
    ),
    walmartOrganic: take(
      ranked.filter((deal) => deal.store === "walmart" && deal.organic),
      limit,
    ),
    aldi: take(ranked.filter((deal) => deal.store === "aldi"), limit),
    dollarGeneral: take(ranked.filter((deal) => deal.store === "dollar-general"), limit),
    cvs: take(ranked.filter((deal) => deal.store === "cvs"), limit),
    walgreens: take(ranked.filter((deal) => deal.store === "walgreens"), limit),
  };
  return {
    generatedFor: "St. Augustine, FL",
    zip,
    focus,
    skippedCount: skipped.length,
    ranked,
    highlights,
    trip: planTrip(ranked, { zip, focus, limit }),
  };
}

export function planTrip(ranked, options = {}) {
  const zip = String(options.zip ?? "32084");
  const focus = options.focus ?? "all";
  const limit = Number(options.limit) > 0 ? Number(options.limit) : 8;
  const preferred = neighborhoodForZip(zip);
  const scoredNeighborhoods = { south: 0, west: 0, north: 0, island: 0 };
  for (const deal of ranked) {
    const neighborhood = deal.neighborhood || preferred;
    if (neighborhood in scoredNeighborhoods) {
      scoredNeighborhoods[neighborhood] += Math.max(0, scoreDeal(deal, { focus }));
    }
  }
  const neighborhood = Object.entries(scoredNeighborhoods).sort((left, right) => right[1] - left[1])[0]?.[0] ?? preferred;
  const local = ranked.filter((deal) => (deal.neighborhood || preferred) === neighborhood);
  const storeScores = new Map();
  for (const deal of local) {
    storeScores.set(deal.store, (storeScores.get(deal.store) ?? 0) + Math.max(0, scoreDeal(deal, { focus })));
  }
  const stops = [];
  if ((focus === "all" || focus === "bogo") && local.some((deal) => deal.store === "publix" && deal.promo === "bogo")) {
    stops.push("publix");
  }
  if ((focus === "all" || focus === "organic") && local.some((deal) => deal.store === "walmart" && deal.organic)) {
    stops.push("walmart");
  }
  const remaining = [...storeScores.entries()]
    .filter(([store]) => !stops.includes(store))
    .sort((left, right) => right[1] - left[1]);
  while (stops.length < 2 && remaining.length > 0) {
    const next = remaining.shift();
    if (next) stops.push(next[0]);
  }
  const selected = [];
  const seen = new Set();
  for (const deal of local) {
    if (!stops.includes(deal.store) || seen.has(deal.id) || selected.length >= limit) continue;
    seen.add(deal.id);
    selected.push(deal);
  }
  return { neighborhood, stops, items: selected };
}

export function toMarkdown(plan) {
  const lines = [
    `# St. Augustine grocery plan (${plan.zip})`,
    "",
    `Focus: ${plan.focus}. Neighborhood: ${plan.trip.neighborhood}.`,
    "",
    "## Publix BOGO",
    ...listItems(plan.highlights.publixBogo),
    "",
    "## Walmart organic",
    ...listItems(plan.highlights.walmartOrganic),
    "",
    "## Aldi",
    ...listItems(plan.highlights.aldi),
    "",
    "## Dollar General",
    ...listItems(plan.highlights.dollarGeneral),
    "",
    "## CVS",
    ...listItems(plan.highlights.cvs),
    "",
    "## Walgreens",
    ...listItems(plan.highlights.walgreens),
    "",
    "## Suggested stops",
    plan.trip.stops.length === 0 ? "- No matching stores in this neighborhood." : plan.trip.stops.map((store) => `- ${store}`).join("\n"),
  ];
  return lines.join("\n");
}

function listItems(deals) {
  if (deals.length === 0) return ["- None found in the current ad set."];
  return deals.map((deal) => {
    const organic = deal.organic ? " organic" : "";
    return `- ${deal.item}${organic}: $${deal.unitPrice.toFixed(2)} each after ${deal.promo} (was $${deal.regularPrice.toFixed(2)})`;
  });
}

function printUsage() {
  console.error("Usage: node rank-deals.mjs <deals.json> [--zip 32084] [--focus all|bogo|organic] [--limit 8] [--markdown]");
}

function parseArgs(argv) {
  const options = { zip: "32084", focus: "all", limit: 8, markdown: false };
  const files = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--markdown") {
      options.markdown = true;
      continue;
    }
    if (arg === "--zip" || arg === "--focus" || arg === "--limit") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) return null;
      if (arg === "--zip") options.zip = value;
      if (arg === "--focus") options.focus = value;
      if (arg === "--limit") options.limit = Number(value);
      index += 1;
      continue;
    }
    if (arg.startsWith("--")) return null;
    files.push(arg);
  }
  if (files.length !== 1) return null;
  if (!["all", "bogo", "organic"].includes(options.focus)) return null;
  if (!Number.isFinite(options.limit) || options.limit < 1) return null;
  return { file: files[0], options };
}

function isCli() {
  const entry = process.argv[1];
  return Boolean(entry) && import.meta.url === pathToFileURL(entry).href;
}

if (isCli()) {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed) {
    printUsage();
    process.exit(1);
  }
  const payload = JSON.parse(readFileSync(parsed.file, "utf8"));
  const deals = Array.isArray(payload) ? payload : payload.deals;
  const plan = rankDeals(deals, parsed.options);
  if (parsed.options.markdown) {
    console.log(toMarkdown(plan));
  } else {
    console.log(JSON.stringify(plan, null, 2));
  }
}

export const storesPath = join(dirname(fileURLToPath(import.meta.url)), "..", "stores.json");
