require("./register-typescript.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { messageMedia } = require("../app/_features/chat/media.ts");

test("extracts video results from persisted media tool calls", () => {
  const media = messageMedia({
    id: "assistant-1",
    role: "assistant",
    content: "",
    toolCalls: [
      {
        id: "tool-1",
        name: "zaojing_generate_media",
        status: "completed",
        result: JSON.stringify({
          id: "task-1",
          taskType: "video_generation",
          resultAssetIds: ["asset-video"],
          resultUrls: ["/api/assets/asset-video"],
        }),
      },
    ],
  });

  assert.deepEqual(media, [
    {
      key: "/api/assets/asset-video",
      kind: "video",
      url: "/api/assets/asset-video",
      assetId: "asset-video",
    },
  ]);
});

test("extracts direct processed assets and ignores failed tools", () => {
  const media = messageMedia({
    id: "assistant-2",
    role: "assistant",
    content: "",
    toolCalls: [
      {
        id: "tool-2",
        name: "zaojing_process_media",
        status: "completed",
        result: JSON.stringify({
          assetId: "audio-1",
          type: "audio",
          url: "/api/assets/audio-1",
        }),
      },
      {
        id: "tool-3",
        name: "zaojing_generate_media",
        status: "failed",
        result: JSON.stringify({
          assetId: "failed-video",
          type: "video",
          url: "/api/assets/failed-video",
        }),
      },
    ],
  });

  assert.equal(media.length, 1);
  assert.equal(media[0].kind, "audio");
  assert.equal(media[0].assetId, "audio-1");
});
