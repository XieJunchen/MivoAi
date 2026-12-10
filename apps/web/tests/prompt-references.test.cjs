require("./register-typescript.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  activeMention,
  collectPromptReferences,
  missingPromptReferences,
  parsePromptReferences,
  referenceAssetGroups,
  resolvePromptDocument,
  serializePrompt,
} = require("../app/_features/drama/promptReferences.ts");

const references = collectPromptReferences(
  { image: ["girl", "dorm"], video: ["camera"] },
  { image: ["dorm", "style"], audio: ["ambience"] },
);

test("autocomplete only recognizes an @ query at the end of the active text part", () => {
  assert.deepEqual(activeMention([{ type: "text", text: "在门打开，@" }]), { query: "", length: 1 });
  assert.deepEqual(activeMention([{ type: "text", text: "@图片 " }]), { query: "图片", length: 4 });
  assert.equal(activeMention([
    { type: "reference", ...references[0] },
    { type: "text", text: " 中的女人从车里走出来" },
  ]), undefined);
  assert.equal(activeMention([{ type: "text", text: "普通文本" }]), undefined);
});

test("reference numbers match unique per-modality request arrays in input order", () => {
  assert.deepEqual(references.map(({ label }) => label), ["图片 1", "图片 2", "图片 3", "视频 1", "音频 1"]);
  assert.deepEqual(referenceAssetGroups(references), {
    image: ["girl", "dorm", "style"], video: ["camera"], audio: ["ambience"],
  });
});

test("multiline prompts keep repeated media references and serialize as plain text", () => {
  const text = "@图片 1 中的女孩作为主角，@图片 2 作为宿舍。\n镜头 1：女孩 @图片 1，参考 @视频 1 的运镜。\n环境音与 @音频 1 融合。";
  const parts = parsePromptReferences(text, references);
  assert.equal(serializePrompt(parts, references), text);
  assert.deepEqual(parts.filter(({ type }) => type === "reference").map(({ assetId }) => assetId),
    ["girl", "dorm", "girl", "camera", "ambience"]);
  assert.deepEqual(missingPromptReferences(parts, references), []);
});

test("persisted references retain asset identity when reference order changes", () => {
  const text = "@图片 1 为女孩，@图片 2 为宿舍";
  const document = { text, parts: parsePromptReferences(text, references) };
  const reordered = collectPromptReferences({}, { image: ["dorm", "girl"] });
  const parts = resolvePromptDocument(text, JSON.parse(JSON.stringify(document)), reordered);
  assert.equal(serializePrompt(parts, reordered), "@图片 2 为女孩，@图片 1 为宿舍");
  assert.deepEqual(referenceAssetGroups(reordered).image, ["dorm", "girl"]);
});

test("removed references remain attached to their original asset and block submission", () => {
  const parts = parsePromptReferences("@图片 1 主角", references);
  const remaining = collectPromptReferences({}, { image: ["dorm"] });
  assert.deepEqual(missingPromptReferences(parts, remaining), ["图片 1"]);
  assert.equal(parts[0].assetId, "girl");
  assert.deepEqual(missingPromptReferences(parsePromptReferences("@图片 99", references), references), ["图片 99"]);
});

test("legacy text and Agent edits are parsed using current references", () => {
  const text = "参考 @图片1 与 @语音1";
  const stale = { text: "old", parts: [{ type: "text", text: "old" }] };
  const parts = resolvePromptDocument(text, stale, references);
  assert.equal(serializePrompt(parts, references), "参考 @图片 1 与 @音频 1");
  assert.deepEqual(resolvePromptDocument(text, { text, parts: null }, references), parts);
  assert.equal(serializePrompt(parsePromptReferences("普通文本\n无引用", []), []), "普通文本\n无引用");
});
