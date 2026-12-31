/**
 * Provides shared utilities for automated data collection,
 * including command-line arguments, file operations, request
 * throttling, candidate deduplication, and dataset merging.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import type {
  BirdItem,
  EcologyProfile,
  TbiaMediaLink,
  MediaAsset,
} from "../src/types";
export const root = resolve(import.meta.dirname, "..");
import { mergeEcology } from "../src/merge-ecology";
import type { ReferenceResult, ReferenceSource } from "../src/reference-traits";
export const argumentsOf = (name: string) =>
  process.argv
    .find((a) => a.startsWith("--" + name + "="))
    ?.slice(name.length + 3);
export const has = (name: string) => process.argv.includes("--" + name);
export const read = <T>(file: string, fallback: T): T =>
  existsSync(resolve(root, file))
    ? JSON.parse(readFileSync(resolve(root, file), "utf8"))
    : fallback;
export function save(file: string, value: unknown) {
  const target = resolve(root, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target + ".tmp", JSON.stringify(value, null, 2));
  renameSync(target + ".tmp", target);
}
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const dataset = () =>
  read<{ rows: Record<string, string>[]; items: BirdItem[] }>(
    "public/data/birds.json",
    { rows: [], items: [] },
  );
export const candidates = () => [
  ...new Map(
    dataset()
      .items.flatMap((i) => i.candidates)
      .map((c) => [c.taxonId, c]),
  ).values(),
];
export interface MoaResult {
  matchPolicy: "api_names_v1" | "api_names_v2";
  scientificName: string;
  status: string;
  reason: string;
  checkedAt: string;
  profile?: EcologyProfile;
  review?: unknown[];
}
export interface TbiaResult {
  scientificName: string;
  status: string;
  checkedAt: string;
  note: string;
  links: TbiaMediaLink[];
  image?: MediaAsset;
  audio?: MediaAsset;
  kindStatus?: Record<string, string>;
}
export async function getText(url: string, delay = 1400) {
  await pause(delay);
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    headers: {
      "User-Agent":
        "BirdSpeciesMatcher/2.1 (research biodiversity catalog; respectful low rate)",
      Accept: "text/html,application/json",
    },
  });
  if (!res.ok) throw Error("HTTP " + res.status);
  return res.text();
}
export function mergeAutomatic() {
  const d = dataset(),
    m = read<Record<string, MoaResult>>("data/automatic/moa-profiles.json", {}),
    t = read<Record<string, TbiaResult>>("data/automatic/tbia-media.json", {});
  const references = Object.fromEntries(
    (["twbf", "avonet", "elton"] as ReferenceSource[]).map((key) => [
      key,
      read<{ records: Record<string, ReferenceResult> }>(
        "data/automatic/" + key + "-traits.json",
        { records: {} },
      ).records,
    ]),
  ) as Record<ReferenceSource, Record<string, ReferenceResult>>;
  for (const i of d.items)
    for (const c of i.candidates) {
      // Remove legacy manually curated data.
      Reflect.deleteProperty(c, "manualEcology");
      Reflect.deleteProperty(c, "domesticSoundLinks");
      delete c.ecology;

      // Validate automatically retrieved ecology records.
      const a = m[c.taxonId];

      const valid =
        a?.scientificName === c.scientificName &&
        ["api_names_v1", "api_names_v2"].includes(a.matchPolicy);

      c.moaStatus = valid ? a.status : "not_checked";

      const moa =
        valid &&
        a.status === "automatic_rules" &&
        a.profile?.method === "automatic_rules"
          ? a.profile
          : undefined;
      const refs = Object.fromEntries(
        Object.entries(references).flatMap(([key, records]) => {
          const r = records[c.taxonId];
          return r?.scientificName === c.scientificName ? [[key, r]] : [];
        }),
      );
      c.ecology = mergeEcology(moa, refs);
      const b = t[c.taxonId];
      c.tbiaStatus =
        b?.scientificName === c.scientificName ? b.status : "not_checked";
      if (b?.scientificName === c.scientificName) {
        c.tbiaMedia = b.links;
        c.tbiaImage = b.image;
        c.tbiaAudio = b.audio;
      } else {
        delete c.tbiaMedia;
        delete c.tbiaImage;
        delete c.tbiaAudio;
      }
    }
  save("public/data/birds.json", d);
  save(
    "public/data/candidates.json",
    d.items.map((i) => ({
      reviewId: i.reviewId,
      originalName: i.originalName,
      candidates: i.candidates,
    })),
  );
}
