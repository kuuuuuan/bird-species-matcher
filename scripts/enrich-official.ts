/**
 * Enriches species candidates with cached TaiCOL taxonomy,
 * and conservation information using API-derived records only.
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { ecoGroup } from "../src/ecology";
import type { BirdItem, TaxonProfile } from "../src/types";
const root = resolve(import.meta.dirname, "..");
const read = <T>(p: string): T =>
  JSON.parse(readFileSync(resolve(root, p), "utf8")) as T;
const dataset = read<{ rows: Record<string, string>[]; items: BirdItem[] }>(
  "public/data/birds.json",
);
const cache = resolve(root, "data/api-cache/taicol");
type Raw = {
  taxon_id: string;
  name_id: number;
  simple_name: string;
  common_name_c: string;
  alternative_name_c: string | null;
  synonyms: string | null;
  rank: string;
  taxon_status: string;
  is_endemic: boolean | null;
  is_in_taiwan: boolean | null;
  alien_type: string | null;
  protected: string | null;
  redlist: string | null;
  iucn: string | null;
  is_terrestrial: boolean | null;
  is_freshwater: boolean | null;
  is_brackish: boolean | null;
  is_marine: boolean | null;
  updated_at: string;
  higher_taxa: {
    rank: string;
    simple_name: string;
    common_name_c: string | null;
  }[];
};
const raw = new Map<string, Raw>();

for (const f of readdirSync(cache).filter((f) => f.endsWith(".json")))
  for (const t of read<{ data: Raw[] }>("data/api-cache/taicol/" + f).data)
    raw.set(t.taxon_id, t);

let matched = 0;
for (const i of dataset.items)
  for (const c of i.candidates) {
    const t = raw.get(c.taxonId);
    if (t && t.simple_name === c.scientificName) {
      const taxonomy = Object.fromEntries(
        t.higher_taxa.map((h) => [
          h.rank,
          h.common_name_c
            ? h.common_name_c + " · " + h.simple_name
            : h.simple_name,
        ]),
      );
      taxonomy[t.rank] =
        (t.common_name_c ? t.common_name_c + " · " : "") + t.simple_name;
      const species =
        t.rank === "Species"
          ? t
          : [...raw.values()].find(
              (r) =>
                r.rank === "Species" &&
                r.simple_name ===
                  t.higher_taxa.find((h) => h.rank === "Species")
                    ?.simple_name &&
                r.taxon_status === "accepted",
            );
      c.taxon = {
        nameId: t.name_id ?? null,
        officialName: t.common_name_c || c.commonName,
        alternativeNames: t.alternative_name_c ?? "",
        synonyms: t.synonyms ?? "",
        speciesScientificName: species?.simple_name,
        speciesCommonName: species?.common_name_c,
        speciesSynonyms: species?.synonyms ?? "",
        taxonomy,
        endemic: t.is_endemic ?? null,
        nativeType: t.alien_type ?? null,
        inTaiwan: t.is_in_taiwan ?? null,
        protected: t.protected ?? null,
        redlist: t.redlist ?? null,
        iucn: t.iucn ?? null,
        environments: [
          ...(t.is_terrestrial === true ? ["陸域（TaiCOL）"] : []),
          ...(t.is_freshwater === true ? ["淡水（TaiCOL）"] : []),
          ...(t.is_brackish === true ? ["半鹹水（TaiCOL）"] : []),
          ...(t.is_marine === true ? ["海洋（TaiCOL）"] : []),
        ],
        updatedAt: t.updated_at,
        source: c.sourceUrl,
      } satisfies TaxonProfile;
      c.ecoGroup = ecoGroup(taxonomy.Order ?? "", c.family);
      matched++;
    } else console.warn("TaiCOL 無法核對：", c.taxonId, c.scientificName);
  }

writeFileSync(
  resolve(root, "public/data/birds.json"),
  JSON.stringify(dataset, null, 2),
);

writeFileSync(
  resolve(root, "public/data/candidates.json"),
  JSON.stringify(
    dataset.items.map((i) => ({
      reviewId: i.reviewId,
      originalName: i.originalName,
      candidates: i.candidates,
    })),
    null,
    2,
  ),
);
console.log("TaiCOL 核對 " + matched);

const unique = [
  ...new Map(
    dataset.items.flatMap((i) => i.candidates).map((c) => [c.taxonId, c]),
  ).values(),
];
console.table([
  {
    來源: "TaiCOL 快取",
    候選: unique.length,
    有分類資料: unique.filter((c) => c.taxon).length,
    無分類資料: unique.filter((c) => !c.taxon).length,
  },
]);
