/**
 * Single source of truth for library upload formats (browser + server).
 * Add a new format by adding a line here — validation everywhere follows.
 */
export type ResourceKind =
  | "pdf"
  | "word"
  | "presentation"
  | "spreadsheet"
  | "text"
  | "ebook"
  | "image"
  | "audio"
  | "video"
  | "archive";

const MB = 1024 * 1024;
const GB = 1024 * MB;

/** Size caps per kind. Storage limits: "resources" bucket 2 GB, "videos" bucket 5 GB. */
export const KIND_MAX_BYTES: Record<ResourceKind, number> = {
  pdf: 2 * GB,
  word: 2 * GB,
  presentation: 2 * GB,
  spreadsheet: 2 * GB,
  text: 500 * MB,
  ebook: 2 * GB,
  image: 200 * MB,
  audio: 2 * GB,
  video: 5 * GB,
  archive: 2 * GB,
};

export const KIND_LABEL: Record<ResourceKind, string> = {
  pdf: "PDF",
  word: "Word document",
  presentation: "Presentation",
  spreadsheet: "Spreadsheet",
  text: "Text / CSV",
  ebook: "E-book",
  image: "Image",
  audio: "Audio",
  video: "Video",
  archive: "Archive",
};

/** extension -> kind + accepted MIME types (browsers sometimes send "" or octet-stream). */
export const FORMATS: Record<string, { kind: ResourceKind; mimes: string[] }> = {
  pdf: { kind: "pdf", mimes: ["application/pdf"] },
  doc: { kind: "word", mimes: ["application/msword"] },
  docx: {
    kind: "word",
    mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  },
  odt: { kind: "word", mimes: ["application/vnd.oasis.opendocument.text"] },
  rtf: { kind: "word", mimes: ["application/rtf", "text/rtf"] },
  ppt: { kind: "presentation", mimes: ["application/vnd.ms-powerpoint"] },
  pptx: {
    kind: "presentation",
    mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  },
  odp: { kind: "presentation", mimes: ["application/vnd.oasis.opendocument.presentation"] },
  xls: { kind: "spreadsheet", mimes: ["application/vnd.ms-excel"] },
  xlsx: {
    kind: "spreadsheet",
    mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  },
  ods: { kind: "spreadsheet", mimes: ["application/vnd.oasis.opendocument.spreadsheet"] },
  txt: { kind: "text", mimes: ["text/plain"] },
  csv: { kind: "text", mimes: ["text/csv", "application/vnd.ms-excel", "text/plain"] },
  md: { kind: "text", mimes: ["text/markdown", "text/plain"] },
  epub: { kind: "ebook", mimes: ["application/epub+zip"] },
  jpg: { kind: "image", mimes: ["image/jpeg"] },
  jpeg: { kind: "image", mimes: ["image/jpeg"] },
  png: { kind: "image", mimes: ["image/png"] },
  gif: { kind: "image", mimes: ["image/gif"] },
  webp: { kind: "image", mimes: ["image/webp"] },
  svg: { kind: "image", mimes: ["image/svg+xml"] },
  mp3: { kind: "audio", mimes: ["audio/mpeg", "audio/mp3"] },
  wav: { kind: "audio", mimes: ["audio/wav", "audio/x-wav", "audio/wave"] },
  m4a: { kind: "audio", mimes: ["audio/mp4", "audio/x-m4a", "audio/m4a"] },
  aac: { kind: "audio", mimes: ["audio/aac"] },
  ogg: { kind: "audio", mimes: ["audio/ogg"] },
  flac: { kind: "audio", mimes: ["audio/flac", "audio/x-flac"] },
  mp4: { kind: "video", mimes: ["video/mp4"] },
  webm: { kind: "video", mimes: ["video/webm"] },
  mov: { kind: "video", mimes: ["video/quicktime"] },
  m4v: { kind: "video", mimes: ["video/x-m4v", "video/mp4"] },
  mkv: { kind: "video", mimes: ["video/x-matroska"] },
  avi: { kind: "video", mimes: ["video/x-msvideo"] },
  zip: { kind: "archive", mimes: ["application/zip", "application/x-zip-compressed"] },
  "7z": { kind: "archive", mimes: ["application/x-7z-compressed"] },
  rar: { kind: "archive", mimes: ["application/vnd.rar", "application/x-rar-compressed"] },
};

const GENERIC_MIMES = ["", "application/octet-stream", "binary/octet-stream"];

export const ACCEPT_ATTR = Object.keys(FORMATS)
  .map((e) => "." + e)
  .join(",");

export function fileExtension(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0
    ? ""
    : name
        .slice(i + 1)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

export type FormatCheck =
  | { ok: true; kind: ResourceKind; ext: string; mime: string; bucket: string }
  | { ok: false; error: string };

/** Validates extension, MIME type and size together. */
export function checkResourceFile(name: string, mime: string, size: number): FormatCheck {
  const ext = fileExtension(name);
  const fmt = FORMATS[ext];
  if (!fmt) {
    return {
      ok: false,
      error: `".${ext || "?"}" files aren't supported yet. Supported: ${Object.keys(FORMATS).join(", ")}.`,
    };
  }
  const m = (mime || "").toLowerCase();
  if (!GENERIC_MIMES.includes(m) && !fmt.mimes.includes(m)) {
    return { ok: false, error: `This file says it is "${m}", which doesn't match a .${ext} file.` };
  }
  if (!Number.isFinite(size) || size <= 0) return { ok: false, error: "The file is empty." };
  const max = ext === "svg" ? 10 * MB : KIND_MAX_BYTES[fmt.kind];
  if (size > max) {
    return {
      ok: false,
      error: `Too large: ${KIND_LABEL[fmt.kind]} files can be up to ${formatBytes(max)}.`,
    };
  }
  return {
    ok: true,
    kind: fmt.kind,
    ext,
    mime: GENERIC_MIMES.includes(m) ? fmt.mimes[0]! : m,
    bucket: fmt.kind === "video" ? "videos" : "resources",
  };
}

export function bucketForKind(kind: string): string {
  return kind === "video" ? "videos" : "resources";
}

export function formatBytes(n: number): string {
  if (n >= GB) return `${(n / GB).toFixed(n % GB ? 1 : 0)} GB`;
  if (n >= MB) return `${Math.round(n / MB)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
