export type ReferenceModality = "image" | "video" | "audio";

export type PromptReference = {
  assetId: string;
  modality: ReferenceModality;
  label: string;
};

export type PromptPart =
  | { type: "text"; text: string }
  | ({ type: "reference" } & PromptReference);

export type PromptDocument = { text: string; parts: PromptPart[] };

const referenceTitles: Record<ReferenceModality, string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
};

// This order and the per-type arrays are shared by the editor and generation request.
export function collectPromptReferences(
  incoming: Partial<Record<ReferenceModality, string[]>>,
  manual: Partial<Record<ReferenceModality, string[]>>,
): PromptReference[] {
  return (["image", "video", "audio"] as const).flatMap((modality) =>
    [...new Set([...(incoming[modality] ?? []), ...(manual[modality] ?? [])])]
      .map((assetId, index) => ({
        assetId,
        modality,
        label: `${referenceTitles[modality]} ${index + 1}`,
      })),
  );
}

export function referenceAssetGroups(references: PromptReference[]) {
  return Object.fromEntries(
    (["image", "video", "audio"] as const).map((modality) => [
      modality,
      references.filter((reference) => reference.modality === modality)
        .map((reference) => reference.assetId),
    ]),
  ) as Record<ReferenceModality, string[]>;
}

export function parsePromptReferences(text: string, references: PromptReference[]): PromptPart[] {
  const parts: PromptPart[] = [];
  const pattern = /@(图片|视频|音频|语音)\s*(\d+)/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    const modality = match[1] === "图片" ? "image" : match[1] === "视频" ? "video" : "audio";
    const label = `${referenceTitles[modality]} ${Number(match[2])}`;
    const reference = references.find((item) => item.modality === modality && item.label === label);
    if (!reference) continue;
    if (match.index > start) parts.push({ type: "text", text: text.slice(start, match.index) });
    parts.push({ type: "reference", ...reference });
    start = match.index + match[0].length;
  }
  if (start < text.length) parts.push({ type: "text", text: text.slice(start) });
  return parts;
}

export function activeMention(parts: PromptPart[]): { query: string; length: number } | undefined {
  const last = parts.at(-1);
  if (last?.type !== "text") return undefined;
  const match = /@([^@\n，。！？,!?]{0,20})$/.exec(last.text);
  return match ? { query: match[1].trim(), length: match[0].length } : undefined;
}

export function serializePrompt(parts: PromptPart[], references: PromptReference[]): string {
  return parts.map((part) => {
    if (part.type === "text") return part.text;
    const reference = references.find((item) => item.assetId === part.assetId && item.modality === part.modality);
    return `@${reference?.label ?? part.label}`;
  }).join("");
}

export function resolvePromptDocument(
  text: string,
  document: PromptDocument | undefined,
  references: PromptReference[],
): PromptPart[] {
  // Agent edits and older canvases can supply plain text without an editor document.
  const validParts = Array.isArray(document?.parts) && document.parts.every((part) =>
    part && (part.type === "text" ? typeof part.text === "string" :
      part.type === "reference" && typeof part.assetId === "string" && typeof part.label === "string" &&
      ["image", "video", "audio"].includes(part.modality)),
  );
  return document?.text === text && validParts ? document.parts : parsePromptReferences(text, references);
}

export function missingPromptReferences(parts: PromptPart[], references: PromptReference[]): string[] {
  return [...new Set(parts.flatMap((part) =>
    part.type === "text"
      ? [...part.text.matchAll(/@(图片|视频|音频|语音)\s*(\d+)/g)].map((match) => `${match[1]} ${Number(match[2])}`)
      : !references.some((item) => item.assetId === part.assetId && item.modality === part.modality) ? [part.label] : [],
  ))];
}
