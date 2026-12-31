/** Downloads immutable reference files and reads CSV/TSV or standard XLSX worksheets without extra runtime dependencies. */
import {
  readFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { dirname, resolve, posix } from "node:path";
import { inflateRawSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import { root, argumentsOf, has } from "./automation-common";
export type Sheet = { name: string; rows: string[][] };

// Decode XML entities and shared-string content from XLSX files.
const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, v: string) =>
    v.startsWith("#")
      ? String.fromCodePoint(
          v[1].toLowerCase() === "x"
            ? parseInt(v.slice(2), 16)
            : Number(v.slice(1)),
        )
      : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[v] ?? ""),
  );
const attr = (s: string, k: string) =>
  decode(s.match(new RegExp("(?:^|\\s)" + k + '="([^"]*)"'))?.[1] ?? "");
const textOf = (s: string) =>
  [
    ...s
      .replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, "")
      .matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g),
  ]
    .map((x) => decode(x[1]))
    .join("");

// Read the XLSX ZIP index and decompress only workbook XML entries.
function unzipXml(buf: Buffer): Map<string, string> {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--)
    if (
      buf.readUInt32LE(i) === 0x06054b50 &&
      i + 22 + buf.readUInt16LE(i + 20) === buf.length
    ) {
      end = i;
      break;
    }
  if (end < 0) throw Error("不是有效的 XLSX ZIP");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const result = new Map<string, string>();
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50)
      throw Error("XLSX ZIP 索引不合法");
    const method = buf.readUInt16LE(at + 10),
      size = buf.readUInt32LE(at + 20),
      raw = buf.readUInt32LE(at + 24),
      n = buf.readUInt16LE(at + 28),
      extra = buf.readUInt16LE(at + 30),
      comment = buf.readUInt16LE(at + 32),
      offset = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + n);
    at += 46 + n + extra + comment;
    if (!/^xl\/.*\.(?:xml|rels)$/.test(name)) continue;
    expanded += raw;
    if (
      expanded > 450_000_000 ||
      offset + 30 > buf.length ||
      buf.readUInt32LE(offset) !== 0x04034b50
    )
      throw Error("XLSX 超過安全限制或 ZIP 損壞");
    const start =
      offset +
      30 +
      buf.readUInt16LE(offset + 26) +
      buf.readUInt16LE(offset + 28);
    if (start + size > buf.length) throw Error("XLSX ZIP 損壞");
    const compressed = buf.subarray(start, start + size);
    const data =
      method === 0
        ? compressed
        : method === 8
          ? inflateRawSync(compressed, { maxOutputLength: Math.max(raw, 1) })
          : null;
    if (!data || data.length !== raw) throw Error("不支援的 XLSX 壓縮格式");
    result.set(name, data.toString("utf8"));
  }
  return result;
}
export function readWorkbook(buf: Buffer, wanted?: RegExp): Sheet[] {
  const zip = unzipXml(buf),
    book = zip.get("xl/workbook.xml"),
    rels = zip.get("xl/_rels/workbook.xml.rels");
  if (!book || !rels) throw Error("XLSX 缺少 workbook");
  const strings = [
    ...(zip.get("xl/sharedStrings.xml") ?? "").matchAll(
      /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g,
    ),
  ].map((x) => textOf(x[1]));
  const links = new Map(
    [...rels.matchAll(/<Relationship\b([^>]+)\/?\s*>/g)].map((x) => [
      attr(x[1], "Id"),
      attr(x[1], "Target"),
    ]),
  );
  return [...book.matchAll(/<sheet\b([^>]+)\/?\s*>/g)]
    .filter((x) => !wanted || wanted.test(attr(x[1], "name")))
    .map((x) => {
      const name = attr(x[1], "name"),
        target = links.get(attr(x[1], "r:id")) ?? "";
      const path = target.startsWith("/")
        ? target.slice(1)
        : posix.normalize("xl/" + target);
      const xml = zip.get(path);
      if (!xml) throw Error("缺少工作表 " + name);
      const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(
        (row) => {
          const values: string[] = [];
          for (const c of row[1].matchAll(
            /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
          )) {
            const ref = attr(c[1], "r"),
              type = attr(c[1], "t");
            const letters = ref.match(/^[A-Z]+/)?.[0] ?? "";
            const idx = letters
              ? [...letters].reduce(
                  (n, ch) => n * 26 + ch.charCodeAt(0) - 64,
                  0,
                ) - 1
              : values.length;
            if (idx < 0 || idx > 16383) throw Error("XLSX 欄位超出範圍");
            const v = decode(
              c[2]?.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? "",
            );
            values[idx] =
              type === "s"
                ? (strings[Number(v)] ?? "")
                : type === "inlineStr"
                  ? textOf(c[2] ?? "")
                  : v;
          }
          return Array.from(
            { length: values.length },
            (_, i) => values[i] ?? "",
          );
        },
      );
      return { name, rows };
    });
}
export function sheetsFrom(
  buf: Buffer,
  name: string,
  wanted?: RegExp,
): Sheet[] {
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50)
    return readWorkbook(buf, wanted);
  const txt = buf.toString("utf8").replace(/^\uFEFF/, "");
  if (/^\s*</.test(txt)) throw Error("取得的是 HTML 而非資料檔");
  return [
    {
      name,
      rows: parse(txt, {
        delimiter: /\t/.test(txt.split(/\r?\n/)[0]) ? "\t" : ",",
        relax_column_count: true,
        bom: true,
        skip_empty_lines: true,
      }),
    },
  ];
}
export async function referenceFile(
  relative: string,
  url: string | (() => Promise<string>),
  validate: (b: Buffer) => void,
) {
  const local = argumentsOf("file"),
    path = resolve(root, local || relative);
  if (local || (!has("refresh") && existsSync(path))) {
    const bytes = readFileSync(path);
    validate(bytes);
    return { bytes, path, origin: local ? "local_file" : "cache" };
  }
  const target = typeof url === "string" ? url : await url();
  const response = await fetch(target, {
    signal: AbortSignal.timeout(120000),
    headers: {
      "User-Agent": "BirdSpeciesMatcher/2.3 (research data download)",
    },
  });
  if (!response.ok)
    throw Error(
      "HTTP " + response.status + "；可從官方頁下載，再使用 --file=路徑",
    );
  const bytes = Buffer.from(await response.arrayBuffer());
  validate(bytes);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + ".tmp", bytes);
  renameSync(path + ".tmp", path);
  return { bytes, path, origin: "download" };
}
