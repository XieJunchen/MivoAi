import type { ChatMessage } from "./types";

export type ChatMediaKind = "image" | "video" | "audio" | "file";

export type ChatMediaAttachment = {
  key: string;
  kind: ChatMediaKind;
  url: string;
  assetId?: string;
};

export function messageMedia(
  message: ChatMessage,
): ChatMediaAttachment[] {
  const media = new Map<string, ChatMediaAttachment>();

  function add(
    url: unknown,
    kind: ChatMediaKind,
    assetId?: string,
  ) {
    if (typeof url !== "string" || !url.trim()) return;
    const resolved = url.trim();
    if (media.has(resolved)) return;
    media.set(resolved, {
      key: resolved,
      kind,
      url: resolved,
      assetId,
    });
  }

  for (const call of message.toolCalls ?? []) {
    if (call.status !== "completed" || !call.result) continue;
    let payload: unknown;
    try {
      payload = JSON.parse(call.result);
    } catch {
      continue;
    }
    const root = asRecord(payload);
    if (!root) continue;
    const task = asRecord(root.task) ?? root;
    const taskType = String(
      task.taskType ?? task.task_type ?? root.taskType ?? "",
    );
    const taskKind = kindForTask(taskType);
    const assetIds = stringList(
      task.resultAssetIds ??
        task.result_asset_ids ??
        root.resultAssetIds ??
        root.result_asset_ids,
    );
    const resultUrls = stringList(
      task.resultUrls ??
        task.result_urls ??
        root.resultUrls ??
        root.result_urls,
    );

    assetIds.forEach((assetId, index) => {
      add(
        resultUrls[index] || `/api/assets/${encodeURIComponent(assetId)}`,
        taskKind,
        assetId,
      );
    });
    resultUrls.forEach((url, index) => {
      add(url, index < assetIds.length ? taskKind : inferKind(url), assetIds[index]);
    });

    const assetId = stringValue(
      root.assetId ?? root.asset_id ?? task.assetId ?? task.asset_id,
    );
    const directUrl = stringValue(root.url ?? task.url);
    const directKind = normalizeKind(
      root.type ?? root.assetType ?? task.type ?? task.assetType,
    );
    if (assetId) {
      add(
        directUrl || `/api/assets/${encodeURIComponent(assetId)}`,
        directKind ?? taskKind,
        assetId,
      );
    } else if (directUrl) {
      add(directUrl, directKind ?? inferKind(directUrl));
    }

    for (const artifactValue of arrayValue(root.artifacts ?? task.artifacts)) {
      const artifact = asRecord(artifactValue);
      if (!artifact) continue;
      const url = stringValue(artifact.url);
      add(
        url,
        normalizeKind(artifact.kind ?? artifact.type) ??
          inferKind(url),
        stringValue(artifact.assetId ?? artifact.asset_id),
      );
    }
  }

  collectContentMedia(message.content, add);
  return [...media.values()];
}

export function messageContentForMarkdown(content: string): string {
  return content
    .replace(
      /```(?:html)?\s*(?=<(?:video|audio|img)\b)[\s\S]*?```/gi,
      "",
    )
    .replace(/<video\b[^>]*>[\s\S]*?<\/video\s*>/gi, "")
    .replace(/<audio\b[^>]*>[\s\S]*?<\/audio\s*>/gi, "")
    .replace(/<video\b[^>]*\/?>/gi, "")
    .replace(/<audio\b[^>]*\/?>/gi, "")
    .replace(/<img\b[^>]*\/?>/gi, "")
    .replace(/<\/?(?:source|track)\b[^>]*>/gi, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function collectContentMedia(
  content: string,
  add: (
    url: unknown,
    kind: ChatMediaKind,
    assetId?: string,
  ) => void,
) {
  for (const tag of mediaTags(content, "video")) {
    for (const url of sourceUrls(tag)) add(url, "video", assetIdFromUrl(url));
  }
  for (const tag of mediaTags(content, "audio")) {
    for (const url of sourceUrls(tag)) add(url, "audio", assetIdFromUrl(url));
  }
  for (const tag of mediaTags(content, "img", true)) {
    for (const url of sourceUrls(tag)) {
      add(url, "image", assetIdFromUrl(url));
    }
  }
}

function mediaTags(
  content: string,
  tag: "video" | "audio" | "img",
  selfClosing = false,
): string[] {
  if (tag === "img" || selfClosing) {
    return content.match(new RegExp(`<${tag}\\b[^>]*>`, "gi")) ?? [];
  }
  return (
    content.match(
      new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"),
    ) ?? []
  );
}

function sourceUrls(markup: string): string[] {
  const urls = new Set<string>();
  const pattern =
    /\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  for (const match of markup.matchAll(pattern)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (value) urls.add(value);
  }
  return [...urls];
}

function assetIdFromUrl(url: string): string | undefined {
  const match = url.match(/\/api\/assets\/([^?#/]+)/i);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function arrayValue(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringList(value: unknown): string[] {
  return arrayValue(value).filter(
    (item): item is string => typeof item === "string" && Boolean(item),
  );
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function kindForTask(taskType: string): ChatMediaKind {
  if (taskType.startsWith("video")) return "video";
  if (taskType.startsWith("audio") || taskType === "transcription") {
    return "audio";
  }
  if (taskType.startsWith("image")) return "image";
  return "file";
}

function normalizeKind(value: unknown): ChatMediaKind | null {
  const kind = stringValue(value).toLowerCase();
  if (kind === "image" || kind === "video" || kind === "audio" || kind === "file") {
    return kind;
  }
  return null;
}

function inferKind(url: unknown): ChatMediaKind {
  const path = stringValue(url).split(/[?#]/, 1)[0].toLowerCase();
  if (/\.(png|jpe?g|webp|gif|bmp)$/.test(path)) return "image";
  if (/\.(mp4|webm|mov|mkv|avi)$/.test(path)) return "video";
  if (/\.(mp3|wav|m4a|flac|ogg)$/.test(path)) return "audio";
  return "file";
}
