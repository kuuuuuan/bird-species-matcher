/**
 * Defines shared TypeScript interfaces for bird observations,
 * species candidates, taxonomic profiles, ecological profiles,
 * media resources, and human verification records.
 */
export interface MediaAsset {
  url: string;
  pageUrl: string;
  title: string;
  artist: string;
  license: string;
  licenseUrl: string;
}

export interface Candidate {
  taxonId: string;
  commonName: string;
  scientificName: string;
  rank: string;
  family: string;
  status: string;
  sourceUrl: string;
  image?: MediaAsset;
  audio?: MediaAsset;
  officialAudio?: MediaAsset;
  tbiaImage?: MediaAsset;
  tbiaAudio?: MediaAsset;
  tbiaMedia?: TbiaMediaLink[];
  tbiaStatus?: string;
  moaStatus?: string;
  taxon?: TaxonProfile;
  ecology?: EcologyProfile;
  ecoGroup?: string;
}

export interface BirdItem {
  reviewId: string;
  originalName: string;
  normalizedName: string;
  totalCount: number;
  routeCounts: Record<string, number>;
  candidates: Candidate[];
  candidateStatus: "unique" | "multiple" | "not_found" | "fetch_failed";
}

export interface SpeciesSelection {
  taxonId: string;
  selectedAt: string;
}

export interface SpeciesSelections {
  datasetVersion: string;
  records: Record<string, SpeciesSelection>;
  // Unverified user input; never treated as a TaiCOL candidate.
  manualNames?: Record<string, { scientificName: string; enteredAt: string }>;
}

export interface TaxonProfile {
  nameId: number | null;
  officialName: string;
  alternativeNames: string;
  synonyms: string;
  speciesScientificName?: string;
  speciesCommonName?: string;
  speciesSynonyms?: string;
  taxonomy: Record<string, string>;
  endemic: boolean | null;
  nativeType: string | null;
  inTaiwan: boolean | null;
  protected: string | null;
  redlist: string | null;
  iucn: string | null;
  environments: string[];
  updatedAt: string;
  source: string;
}
export const ECOLOGY_FIELDS = [
  "habitat",
  "abundance",
  "residency",
  "elevation",
  "features",
  "diet",
  "behavior",
  "lifestyle",
  "trophicNiche",
  "trophicLevel",
  "foragingStrata",
  "measurements",
  "globalHabitat",
  "seasonalStatus",
] as const;
export type EcologyField = (typeof ECOLOGY_FIELDS)[number];
export interface FieldProvenance {
  sourceName: string;
  sourceUrl: string;
  sourceScientificName: string;
  scope: string;
  method: string;
  retrievedAt: string;
  raw?: string;
  citation?: string;
}
export interface EcologyProfile {
  sourceName: string;
  sourceUrl: string;
  sourceScientificName: string;
  scope: string;
  habitat: string[];
  abundance: string[];
  residency: string[];
  features: string[];
  diet: string[];
  elevation: string[];
  behavior: string[];
  description: string;
  retrievedAt: string;
  soundLinks: { title: string; url: string; note: string }[];
  method?: "automatic_rules" | "merged_sources";
  fieldSources?: Partial<
    Record<EcologyField | "description" | "soundLinks", FieldProvenance>
  >;
  lifestyle?: string[];
  trophicNiche?: string[];
  trophicLevel?: string[];
  foragingStrata?: string[];
  measurements?: string[];
  globalHabitat?: string[];
  seasonalStatus?: string[];
  sourceCitation?: string;
}

export interface TbiaMediaLink {
  kind: "image" | "audio";
  url: string;
  pageUrl: string;
  license: string;
  partner: string;
  dataset: string;
  recordId: string;
  creator: string;
  reportedObserver: string;
  embeddable: boolean;
  note: string;
}
