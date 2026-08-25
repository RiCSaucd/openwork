import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect } from "vitest";
import { test } from "@openwork/testkit";
import { parseSkillMarkdown } from "../../ee/packages/utils/src/skill-markdown.ts";
import {
  effectiveUnitPrice,
  neighborhoodForZip,
  rankDeals,
} from "../../.opencode/skills/st-augustine-grocery-deals/scripts/rank-deals.mjs";

const repoRoot = resolve(import.meta.dirname, "../..");
const skillDir = join(repoRoot, ".opencode/skills/st-augustine-grocery-deals");
const retailers = ["publix", "walmart", "aldi", "dollar-general", "cvs", "walgreens"];

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function recordValue(value: unknown, key: string): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Expected object with ${key}`);
  }
  return Reflect.get(value, key);
}

function loadSampleDeals(): unknown[] {
  const deals = recordValue(readJson(join(skillDir, "scripts/sample-deals.json")), "deals");
  if (!Array.isArray(deals)) {
    throw new Error("sample-deals.json must have a deals array");
  }
  return deals;
}

test("the St. Augustine grocery skill is loadable and names every requested store", async ({ evidence }) => {
  const skill = parseSkillMarkdown(readFileSync(join(skillDir, "SKILL.md"), "utf8"));
  const stores = readJson(join(skillDir, "stores.json"));

  expect(skill.hasFrontmatter).toBe(true);
  expect(skill.name).toBe("st-augustine-grocery-deals");
  expect(skill.description.length).toBeGreaterThan(50);
  expect(skill.description.length).toBeLessThanOrEqual(1024);
  expect(skill.description).toMatch(/Publix BOGO/);
  expect(skill.description).toMatch(/Walmart organic deals/);
  expect(skill.description).toMatch(/St\. Augustine grocery deals/);
  expect(skill.body).toMatch(/When to use/i);
  expect(recordValue(stores, "defaultZip")).toBe("32084");

  const catalog = recordValue(stores, "retailers");
  if (catalog === null || typeof catalog !== "object" || Array.isArray(catalog)) {
    throw new Error("stores.json retailers must be an object");
  }

  for (const retailer of retailers) {
    const needle = retailer === "dollar-general" ? "dollar general" : retailer;
    expect(skill.body.toLowerCase(), `${retailer} missing from skill body`).toContain(needle);
    const entry = Reflect.get(catalog, retailer);
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`${retailer} catalog missing`);
    }
    expect(Reflect.get(entry, "weeklyAd"), `${retailer} weekly ad`).toMatch(/^https:\/\//);
    const locations = Reflect.get(entry, "locations");
    if (!Array.isArray(locations) || locations.length === 0) {
      throw new Error(`${retailer} locations missing`);
    }
    expect(
      locations.every((location) => {
        return location !== null
          && typeof location === "object"
          && String(Reflect.get(location, "zip")).startsWith("320");
      }),
    ).toBe(true);
  }

  evidence.fact(
    "The skill is a loadable St. Augustine grocery playbook for Publix BOGO, Walmart organic, Aldi, Dollar General, CVS, and Walgreens",
    "SKILL.md has a kebab-case name, trigger phrases, and a body that names every retailer; stores.json maps each banner to a 320xx location and weekly-ad URL.",
    true,
  );
});

test("ranking halves Publix BOGO, keeps Walmart organic separate from conventional rollbacks, and nets ExtraBucks", async ({ evidence }) => {
  const plan = rankDeals(loadSampleDeals(), { zip: "32086", focus: "all", limit: 8 });
  const strawberries = plan.ranked.find((deal) => deal.id === "publix-strawberries-bogo");
  const chips = plan.ranked.find((deal) => deal.id === "walmart-conventional-chips");
  const milk = plan.ranked.find((deal) => deal.id === "walmart-organic-milk");
  const toothpaste = plan.ranked.find((deal) => deal.id === "cvs-toothpaste-eb");

  if (!strawberries || !chips || !milk || !toothpaste) {
    throw new Error("sample-deals.json is missing required ranking fixtures");
  }

  expect(strawberries.unitPrice).toBe(3.00);
  expect(plan.highlights.publixBogo.map((deal) => deal.id)).toContain("publix-strawberries-bogo");
  expect(plan.highlights.publixBogo.every((deal) => deal.store === "publix")).toBe(true);
  expect(plan.highlights.walmartOrganic.map((deal) => deal.id)).toEqual(["walmart-organic-milk"]);
  expect(plan.highlights.walmartOrganic.map((deal) => deal.id)).not.toContain("walmart-conventional-chips");
  expect(milk.savingsPercent).toBeGreaterThan(chips.savingsPercent);
  expect(toothpaste.unitPrice).toBe(2.00);
  expect(plan.highlights.cvs.map((deal) => deal.id)).toContain("cvs-toothpaste-eb");
  expect(plan.highlights.aldi.every((deal) => deal.store === "aldi")).toBe(true);
  expect(plan.trip.neighborhood).toBe("south");
  expect(plan.trip.stops).toEqual(["publix", "walmart"]);

  const organicOnly = rankDeals(loadSampleDeals(), { zip: "32086", focus: "organic", limit: 8 });
  expect(organicOnly.highlights.walmartOrganic.every((deal) => deal.organic)).toBe(true);
  expect(organicOnly.trip.items.some((deal) => deal.store === "walmart" && deal.organic)).toBe(true);

  evidence.fact(
    "Deal ranking uses BOGO unit price, organic-only Walmart highlights, and ExtraBucks net price",
    "Strawberries BOGO at $5.99 become $3.00 each; conventional chips stay out of Walmart organic; CVS toothpaste nets $2.00 after $3 ExtraBucks; the 32086 trip stays in the south cluster.",
    true,
  );
});

test("the rank-deals CLI prints a markdown plan that names every banner", async ({ evidence }) => {
  const output = execFileSync(
    process.execPath,
    [
      join(skillDir, "scripts/rank-deals.mjs"),
      join(skillDir, "scripts/sample-deals.json"),
      "--zip",
      "32086",
      "--markdown",
    ],
    { encoding: "utf8" },
  );

  expect(output).toContain("## Publix BOGO");
  expect(output).toContain("## Walmart organic");
  expect(output).toContain("## Aldi");
  expect(output).toContain("## Dollar General");
  expect(output).toContain("## CVS");
  expect(output).toContain("## Walgreens");
  expect(output).toContain("Strawberries 16 oz");
  expect(output).not.toContain("Great Value potato chips");
  expect(neighborhoodForZip("32080")).toBe("island");
  expect(effectiveUnitPrice({ item: "BOGO test", salePrice: 4, promo: "bogo" })).toBe(2);

  evidence.fact(
    "The bundled ranker can be run from the CLI and prints a six-store shopping plan",
    "rank-deals.mjs --markdown emits sections for Publix BOGO, Walmart organic, Aldi, Dollar General, CVS, and Walgreens from the sample ad set.",
    true,
  );
});
