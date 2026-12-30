/**
 * Parses Ministry of Agriculture bird illustration HTML pages,
 * validates scientific identities, and extracts structured
 * ecological information using conservative rule-based methods.
 */
import type { Candidate, EcologyProfile } from "./types";
export const MOA_BASE = "https://kmweb.moa.gov.tw";
export const moaPage = (id: string) =>
  MOA_BASE +
  "/theme_data.php?theme=bird_illustration&id=" +
  encodeURIComponent(id);
export interface MoaEntry {
  id: string;
  name: string;
  scientific: string;
}
export interface MoaPage extends MoaEntry {
  sections: {
    morphology: string;
    habitat: string;
    residency: string;
    source: string;
  };
  audioCredit: string;
  recordings: string[];
  hasAudio: boolean;
  retrievedAt: string;
}

export type MatchScope = "exact" | "species_reference";
export interface MoaMatch {
  entry: MoaEntry;
  scope: MatchScope;
}
export const normalizeZh = (s: string) =>
  s.replace(/臺/g, "台").replace(/\s+/g, "").trim();

function entity(s: string): string {
  return s.replace(
    /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
    (_, v: string) => {
      if (v[0] === "#") {
        const n =
          v[1].toLowerCase() === "x"
            ? parseInt(v.slice(2), 16)
            : Number(v.slice(1));
        return Number.isInteger(n) && n >= 0 && n <= 0x10ffff
          ? String.fromCodePoint(n)
          : "";
      }
      return (
        { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[
          v.toLowerCase()
        ] ?? ""
      );
    },
  );
}
export function htmlText(html: string): string {
  return entity(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, "")
      .replace(/<style\b[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?\s*>|<\/(?:p|li|div)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\r/g, "")
    .replace(/[\t ]+/g, " ")
    .replace(/\n\s*\n/g, "\n")
    .trim();
}
function attr(s: string, key: string) {
  return entity(
    s.match(
      new RegExp("\\b" + key + "\\s*=\\s*[\"']([^\"']*)[\"']", "i"),
    )?.[1] ?? "",
  );
}
export function scientificKey(name: string): string {
  const m = name
    .trim()
    .match(/^([A-Z][a-z]+)\s+([a-z][a-z-]+)(?:\s+([a-z][a-z-]+))?/);
  return m ? m.slice(1).filter(Boolean).join(" ") : "";
}
const bin = (s: string) => scientificKey(s).split(" ").slice(0, 2).join(" ");
export function parseMoaIndex(html: string): MoaEntry[] {
  const result = new Map<string, MoaEntry>();
  for (const m of html.matchAll(/<a\b([^>]+)>([\s\S]*?)<\/a>/gi)) {
    if (!attr(m[1], "class").split(/\s+/).includes("title")) continue;
    const href = attr(m[1], "href");
    if (!href.includes("theme_data.php")) continue;
    let u: URL;
    try {
      u = new URL(href, MOA_BASE);
    } catch {
      continue;
    }
    if (
      u.origin !== MOA_BASE ||
      u.searchParams.get("theme") !== "bird_illustration"
    )
      continue;
    const id = u.searchParams.get("id") ?? "",
      name = attr(m[1], "title"),
      scientific = htmlText(
        m[2].match(/<span\b[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? "",
      );
    if (/^\d+$/.test(id) && name && scientificKey(scientific))
      result.set(id, { id, name, scientific });
  }
  return [...result.values()];
}
export function parseMoaPage(
  html: string,
  e: MoaEntry,
  now = new Date().toISOString(),
): MoaPage {
  const td = (id: string) =>
    html.match(
      new RegExp(
        "<td\\b[^>]*\\bid=[\"']" + id + "[\"'][^>]*>([\\s\\S]*?)<\\/td>",
        "i",
      ),
    )?.[1] ?? "";
  const scientific = htmlText(td("tdA0")),
    sections = new Map<string, string>();
  for (const m of html.matchAll(
    /<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi,
  ))
    sections.set(htmlText(m[1]), htmlText(m[2]));
  if (
    !scientificKey(scientific) ||
    scientificKey(scientific) !== scientificKey(e.scientific) ||
    !sections.get("棲地與習性")
  )
    throw Error("頁面學名與圖鑑索引不一致，或生態欄位缺失；不可當有效資料");
  const audio = td("tdA5"),
    audioCredit = htmlText(audio),
    recordings = [
      ...new Set([...audioCredit.matchAll(/XC\s*(\d+)/gi)].map((m) => m[1])),
    ];
  return {
    ...e,
    scientific,
    sections: {
      morphology: sections.get("形態特徵") ?? "",
      habitat: sections.get("棲地與習性") ?? "",
      residency: sections.get("遷留型態") ?? "",
      source: sections.get("資料出處") ?? "",
    },
    audioCredit,
    recordings,
    hasAudio: /\bdata-src\s*=|<audio\b/i.test(audio),
    retrievedAt: now,
  };
}

// Match species profiles using API-derived names,
export function matchMoa(
  c: Candidate,
  index: MoaEntry[],
): {
  match?: MoaMatch;
  review: MoaEntry[];
  reason: string;
} {
  const sci = scientificKey(c.scientificName);

  if (!sci) {
    return {
      review: [],
      reason: "候選學名無效",
    };
  }

  const names = [
    c.commonName,
    c.taxon?.officialName ?? "",
    ...(c.taxon?.alternativeNames ?? "").split(/[、,，;；|]/),
  ]
    .map(normalizeZh)
    .filter(Boolean);

  // Exact scientific and Chinese-name matching.
  const same = index.filter((e) => scientificKey(e.scientific) === sci);

  if (same.length === 1 && names.includes(normalizeZh(same[0].name))) {
    return {
      match: {
        entry: same[0],
        scope: "exact",
      },
      review: [],
      reason: "學名與中文名一致",
    };
  }

  if (same.length) {
    return {
      review: same,
      reason: "學名相同但名稱衝突或多頁",
    };
  }

  // Species-level reference for subspecies.
  const higher = index.filter(
    (e) =>
      c.rank === "Subspecies" &&
      scientificKey(e.scientific) === bin(sci) &&
      scientificKey(e.scientific).split(" ").length === 2,
  );

  if (higher.length === 1 && names.includes(normalizeZh(higher[0].name))) {
    return {
      match: {
        entry: higher[0],
        scope: "species_reference",
      },
      review: [],
      reason: "同種但非指定亞種",
    };
  }

  return {
    review: index.filter(
      (e) =>
        names.includes(normalizeZh(e.name)) || bin(e.scientific) === bin(sci),
    ),
    reason: "無唯一可信學名與中文名比對",
  };
}

const uniq = (a: string[]) => [...new Set(a.filter(Boolean))];
type Rule = [string, RegExp];
const habRules: Rule[] = [
  ["河口與泥灘地", /河口|泥灘|潮間帶|紅樹林/],
  ["淺水區、水田與魚塭", /水田|魚塭|養殖池|淺水/],
  [
    "湖泊、沼澤與溪流",
    /湖泊|湖邊|湖畔|沼澤|溪流|溪澗|溪谷|池塘|河川|河邊|水庫|水域|濕地/,
  ],
  ["海岸與外海", /海岸|海邊|外海|沿海|近海|離岸/],
  [
    "草生地與農耕地",
    /草地|草生|草原|草澤|農耕|農田|農地|農村|果園|茶園|耕地|開墾地|田野|旱田/,
  ],
  ["聚落與公園綠地", /都市|城鎮|市區|公園|聚落|住家|庭園|校園|村落|建築物/],
  [
    "森林與山區",
    /森林|樹林|林地|山區|山地|山坡|林緣|闊葉林|針葉林|次生林|灌叢|灌木叢|竹林|林下|林底|林冠|林間|闊葉樹/,
  ],
];
const dietRules: Rule[] = [
  ["昆蟲", /昆蟲|蟲類|蚜蟲|甲蟲|蝗蟲|蝶蛾|毛蟲|鱗翅目|白蟻/],
  ["果實", /果實|水果|漿果|野果/],
  ["種子", /種子|穀粒|穀物|草籽|稻穀|毬果/],
  ["花蜜", /花蜜/],
  ["魚類", /魚類|小魚|魚蝦/],
  ["甲殼類", /甲殼|蝦|蟹/],
  ["軟體動物", /軟體動物|螺類|蛤/],
  ["小型脊椎動物", /小型脊椎|鼠類|小鳥|幼鳥|蛙類|蜥蜴|蛇類/],
  ["無脊椎動物", /無脊椎|蚯蚓|蜘蛛/],
  ["腐肉", /腐肉|動物屍體/],
];
const behaviorRules: Rule[] = [
  ["單獨活動", /單獨|獨自/],
  ["成對活動", /成對|兩隻/],
  ["群體活動", /成群|小群|群居|群體活動|結群/],
  ["混群", /混群|混合鳥群|混合群|混棲|混雜於其他/],
  ["地面活動", /地面活動|地面上覓食|地面覓食|地上活動|地面行走/],
  ["樹冠活動", /樹冠|樹梢/],
  ["林下活動", /林下|森林底層|樹林底層|林底|灌叢底層/],
  ["樹洞築巢", /樹洞.{0,10}(?:築巢|營巢)|(?:築巢|營巢).{0,10}樹洞/],
  ["領域性", /領域性|護域|領域行為/],
  ["盤旋飛行", /盤旋/],
  ["垂直遷移", /垂直遷移|降遷|向下遷移|下移|移至低海拔|低海拔度冬/],
];
const neg =
  /不會|不具|極少|很少|甚少|少有|不曾|未見|避免|並非|不是|不出現|不喜|不進入|沒有|尚無|不在/;
function ruleTags(text: string, rules: Rule[]): string[] {
  const clauses = text.split(/[。；;，,、\n]/).filter((x) => !neg.test(x));
  return rules
    .filter(([, r]) => clauses.some((x) => r.test(x)))
    .map(([label]) => label);
}
function extractDiet(text: string): string[] {
  // Require feeding context in each sentence; exclusions and predator/prey descriptions are not assumed.
  const clauses = text
    .split(/[。；;\n]/)
    .filter(
      (s) =>
        /(?:以.{0,70}為食|食性|食物|主食|吃食|捕食|捕捉|取食|採食|攝食|啄食|食用)/.test(
          s,
        ) &&
        !neg.test(s) &&
        !/(?:被.{0,15}捕食|天敵|遭.{0,15}捕食)/.test(s),
    );
  return ruleTags(clauses.join("。"), dietRules);
}
function elevation(text: string): string[] {
  const tags = ruleTags(text, [
    ["低海拔", /低海拔|低地|平地/],
    ["中海拔", /中海拔|中高海拔|中低海拔|中山帶/],
    ["高海拔", /高海拔|高山帶/],
  ]);
  const src = text.replace(/(\d),(?=\d{3}\b)/g, "$1");
  for (const m of src.matchAll(
    /(?:海拔\s*)?(\d{2,4})\s*(?:至|到|[–—~～－-])\s*(\d{2,4})\s*(?:公尺|米|m\b)/gi,
  )) {
    const a = Number(m[1]),
      b = Number(m[2]);
    if (a <= b && b <= 4000) tags.push(a + "–" + b + " 公尺");
  }
  for (const m of src.matchAll(
    /海拔\s*(\d{1,4})\s*(?:公尺|米|m\b)\s*(以下|以上)?/gi,
  )) {
    const a = Number(m[1]);
    if (a <= 4000) tags.push(a + " 公尺" + (m[2] ?? ""));
  }
  return uniq(tags);
}
function features(s: string): string[] {
  const rules: Rule[] = [
    ["長尾", /長尾|尾.{0,5}(?:較長|甚長|特長)/],
    ["短尾", /短尾|尾.{0,5}(?:較短|很短)/],
    ["彎喙", /彎曲|下彎|彎鉤|彎嘴|彎喙/],
    ["粗厚喙", /喙.{0,5}(?:粗厚|粗大|粗壯)|粗厚.{0,4}喙/],
    ["尖喙", /喙.{0,5}(?:細長|尖細|尖銳)/],
    ["白色眉線", /白色眉線|白眉|眉.{0,6}白色/],
    ["黑色頭部", /黑頭|頭部.{0,12}(?:黑色|黑褐色)|頭頂.{0,6}黑色/],
    ["紅色喙", /紅嘴|紅喙|喙.{0,8}(?:紅色|鮮紅|橙紅)/],
    ["羽毛有斑紋", /斑點|橫斑|縱斑|斑紋|條紋/],
    ["雌雄外形相似", /雌雄同型|雌雄鳥同色|雌雄相似|雌雄鳥外形相似/],
    ["額冠或冠羽", /羽冠|冠羽/],
  ];
  return ruleTags(s, rules);
}
function taiwanStatus(s: string): { abundance: string[]; residency: string[] } {
  const abundance: string[] = [],
    residency: string[] = [];
  // Restrict to explicit Taiwan sentences, do not interpret global range.
  for (const sentence of s.split(/[。；\n]/)) {
    if (!/臺灣|台灣|本島|全臺|全台/.test(sentence)) continue;
    for (const clause of sentence.split(/，|,/)) {
      if (!/臺灣|台灣|本島|全臺|全台/.test(clause)) continue;
      if (/尚無|不確定|未知|可能|推測|曾為|過去|早年/.test(clause)) continue;
      if (/不普遍|不常見|不甚普遍|數量較少/.test(clause))
        abundance.push("不普遍");
      else if (/稀有|罕見/.test(clause)) abundance.push("稀有");
      else if (/普遍|常見/.test(clause)) abundance.push("常見");
      if (!/不是|並非|不屬於/.test(clause))
        for (const tag of ["留鳥", "冬候鳥", "夏候鳥", "過境鳥", "迷鳥"])
          if (clause.includes(tag)) residency.push(tag);
    }
  }
  return { abundance: uniq(abundance), residency: uniq(residency) };
}
export function deriveMoaEcology(
  page: MoaPage,
  scope: MatchScope,
): EcologyProfile {
  const h = page.sections.habitat,
    m = page.sections.morphology,
    r = page.sections.residency;
  const habitat = ruleTags(h, habRules),
    els = elevation(h),
    f = features(m),
    diet = extractDiet(h),
    behavior = ruleTags(h + "。" + r, behaviorRules);
  // Rarity and residency may differ across subspecies or old taxonomic concepts. Do not transfer them.
  const status =
    scope === "exact" ? taiwanStatus(r) : { abundance: [], residency: [] };
  const scopeLabel =
    scope === "exact"
      ? "學名相符；文獻描述，非即時調查"
      : "種層級文獻，非此亞種專屬；不套用稀有度／遷留型態";

  const parts = [
    habitat.length ? "文獻棲地標籤為" + habitat.join("、") + "。" : "",
    els.length ? "海拔相關記載：" + els.join("、") + "。" : "",
    diet.length ? "文獻食性關鍵詞：" + diet.join("、") + "。" : "",
    behavior.length ? "活動與行為：" + behavior.join("、") + "。" : "",
    f.length ? "辨識特徵：" + f.join("、") + "。" : "",
    status.abundance.length || status.residency.length
      ? "臺灣文獻描述：" +
        [...status.abundance, ...status.residency].join("、") +
        "。"
      : "",
  ].filter(Boolean);
  const url = moaPage(page.id);
  const soundLinks = page.recordings.map((id) => ({
    title: "農業部圖鑑選錄 · XC" + id,
    url: "https://xeno-canto.org/" + id,
    note: "第三方錄音，依原錄音頁授權；非政府自錄，需核對亞種。",
  }));
  if (page.hasAudio && !soundLinks.length)
    soundLinks.push({
      title: "農業部圖鑑頁面錄音",
      url,
      note: "請至原頁試聽及確認作者、授權；未確認不直接嵌入。",
    });
  return {
    sourceName: "農業部農業知識入口網（自動爬蟲）",
    sourceUrl: url,
    sourceScientificName: page.scientific,
    scope: scopeLabel,
    habitat,
    abundance: status.abundance,
    residency: status.residency,
    elevation: els,
    features: f,
    diet,
    behavior,
    description:
      parts.join("\n") ||
      "原頁已有文字，但規則尚未識別可安全整理的特徵。請查閱來源。",
    retrievedAt: page.retrievedAt,
    soundLinks,
    method: "automatic_rules",
    sourceCitation: "農業部鳥類圖鑑（原頁有資料出處與作者）",
  };
}
