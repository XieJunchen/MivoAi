"use client";

import { Clapperboard, Film, LoaderCircle, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { saveDramaShotPrompt } from "../../../_features/drama/api";
import type { DramaShot } from "../../../_features/drama/types";
import { useDramaAssets } from "../../../_features/drama/useDramaAssets";
import { useDramaProduction } from "../../../_features/drama/useDramaProduction";
import { mediaAssetUrl } from "../../../_features/media/api";
import {
  modelDefaults,
  promptKeyOf,
  useMediaTask,
} from "../../../_features/media/useMediaTask";
import { useModelSettings } from "../../../_features/models/useModelSettings";
import type { StudioViewProps } from "../DramaStudio";

type FlatShot = DramaShot & { sceneHeading: string };

const frameSlots: Array<{
  id: string;
  label: string;
  promptSlot: "first_frame" | "last_frame" | "grid9" | "storyboard";
  assetKey: "firstFrameAssetId" | "lastFrameAssetId" | "grid9AssetId" | "storyboardAssetId";
}> = [
  { id: "first", label: "首帧", promptSlot: "first_frame", assetKey: "firstFrameAssetId" },
  { id: "last", label: "尾帧", promptSlot: "last_frame", assetKey: "lastFrameAssetId" },
  { id: "grid9", label: "九宫格", promptSlot: "grid9", assetKey: "grid9AssetId" },
  { id: "storyboard", label: "故事板", promptSlot: "storyboard", assetKey: "storyboardAssetId" },
];

export function StoryboardView({
  project,
  episodes,
  episodeId,
  onEpisode,
  shotId,
  onShot,
  onAskAgent,
  refreshToken,
}: StudioViewProps) {
  const production = useDramaProduction(project.id);
  const library = useDramaAssets(project.id);

  useEffect(() => {
    if (!refreshToken) return;
    void production.refresh();
    void library.refresh();
    // The token is an explicit Agent mutation signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  const shots = useMemo<FlatShot[]>(
    () =>
      episodes
        .filter((episode) => !episodeId || episode.id === episodeId)
        .flatMap((episode) =>
          episode.scenes.flatMap((scene) =>
            scene.shots.map((shot) => ({ ...shot, sceneHeading: scene.heading })),
          ),
        ),
    [episodes, episodeId],
  );
  const active = shots.find((item) => item.id === shotId) ?? shots[0] ?? null;

  if (!shots.length) {
    return (
      <section className="drs-empty">
        <Clapperboard size={26} />
        <h2>还没有分镜</h2>
        <p>剧本确认后，让 Agent 把每一集拆成镜头，再为每个镜头生成首帧和故事板。</p>
        <button
          type="button"
          className="drs-btn is-primary"
          onClick={() =>
            onAskAgent("请读取已确认的剧本，拆分出分集、场次和镜头，并为每个镜头生成首帧。")
          }
        >
          <Sparkles size={15} /> 让 Agent 拆分镜
        </button>
      </section>
    );
  }

  return (
    <>
      <header className="drs-head">
        <div>
          <h2>分镜</h2>
          <p>
            {shots.length} 个镜头 ·{" "}
            {shots.filter((shot) => shot.firstFrameAssetId).length} 个已有首帧
          </p>
        </div>
        <div>
          {episodes.length > 1 && (
            <div className="drs-chips">
              <button
                type="button"
                className={`drs-chip${episodeId ? "" : " active"}`}
                onClick={() => onEpisode(null)}
              >
                全部
              </button>
              {episodes.map((episode) => (
                <button
                  key={episode.id}
                  type="button"
                  className={`drs-chip${episodeId === episode.id ? " active" : ""}`}
                  onClick={() => onEpisode(episode.id)}
                >
                  第 {episode.episodeNumber} 集
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      <div className="drs-grid">
        {shots.map((shot, index) => (
          <button
            key={shot.id}
            type="button"
            className="drs-card"
            onClick={() => onShot(shot.id)}
            style={{ textAlign: "left", cursor: "pointer", background: shot.id === active?.id ? "var(--subtle)" : undefined }}
          >
            <div className="drs-media">
              {shot.firstFrameAssetId ? (
                <img src={mediaAssetUrl(shot.firstFrameAssetId)} alt="" />
              ) : (
                <span>
                  <Film size={18} />
                </span>
              )}
              <span className="drs-media-badge">
                {String(index + 1).padStart(2, "0")} · {shot.durationSeconds} 秒
              </span>
            </div>
            <div className="drs-card-body">
              <strong>{shot.title}</strong>
              <small>{shot.sceneHeading}</small>
              {shot.dialogue && <p>{shot.dialogue}</p>}
              <small>
                画面{" "}
                {[
                  shot.firstFrameAssetId,
                  shot.lastFrameAssetId,
                  shot.grid9AssetId,
                  shot.storyboardAssetId,
                ].filter(Boolean).length}
                /4 · 视频{shot.videoAssetId ? " ✓" : " —"} · 配音
                {shot.audioAssetId ? " ✓" : " —"}
              </small>
            </div>
          </button>
        ))}
      </div>

      {active && (
        <ShotEditor
          projectId={project.id}
          shot={active}
          referenceIds={library.entities
            .filter((entity) =>
              active.entityReferences?.some((ref) => ref.entityId === entity.id),
            )
            .flatMap((entity) => (entity.primaryAssetId ? [entity.primaryAssetId] : []))}
          attachShotAssets={production.attachShotAssets}
          onAskAgent={onAskAgent}
        />
      )}
    </>
  );
}

function ShotEditor({
  projectId,
  shot,
  referenceIds,
  attachShotAssets,
  onAskAgent,
}: {
  projectId: string;
  shot: FlatShot;
  referenceIds: string[];
  attachShotAssets: (
    shotId: string,
    input: {
      status?: DramaShot["status"];
      firstFrameAssetId?: string;
      lastFrameAssetId?: string;
      grid9AssetId?: string;
      storyboardAssetId?: string;
    },
  ) => Promise<DramaShot | null>;
  onAskAgent: (prompt: string) => void;
}) {
  const models = useModelSettings();
  const generation = useMediaTask();
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setPrompts({});
    setNotice("");
  }, [shot.id]);

  const imageModel = useMemo(
    () =>
      models.models.find(
        (model) =>
          model.capabilities.includes("image_generation") &&
          model.integrationStatus === "ready" &&
          model.configured,
      ) ?? null,
    [models.models],
  );

  function defaultPrompt(slot: (typeof frameSlots)[number]) {
    return [
      `镜头：${shot.title}`,
      `场次：${shot.sceneHeading}`,
      shot.description,
      shot.dialogue ? `对白：${shot.dialogue}` : "",
      `画面：${slot.label}`,
    ]
      .filter(Boolean)
      .join("。");
  }

  async function generate(slot: (typeof frameSlots)[number]) {
    if (!imageModel) {
      setNotice("模型中心没有可用的图片模型");
      return;
    }
    const prompt =
      prompts[slot.id]?.trim() ||
      shot.promptOverrides?.[slot.promptSlot] ||
      defaultPrompt(slot);
    await saveDramaShotPrompt(shot.id, slot.promptSlot, prompt);
    const assetId = await generation.run(slot.id, {
      providerId: imageModel.providerId,
      modelId: imageModel.id,
      taskType: "image_generation",
      prompt,
      images: referenceIds,
      parameters: {
        ...modelDefaults(imageModel),
        [promptKeyOf(imageModel)]: prompt,
      },
    });
    if (!assetId) return;
    await attachShotAssets(shot.id, {
      [slot.assetKey]: assetId,
      status: "keyframe_ready",
    });
    setNotice(`${slot.label}已生成`);
  }

  return (
    <section className="drs-section">
      <div className="drs-head">
        <div>
          <h3>{shot.title}</h3>
          <p>
            {shot.sceneHeading} · {shot.durationSeconds} 秒 · 对白：{shot.dialogue || "无"}
          </p>
        </div>
        <button
          type="button"
          className="drs-btn"
          onClick={() => onAskAgent(`请完善镜头「${shot.title}」的画面描述并生成首帧。`)}
        >
          <Sparkles size={14} /> 让 Agent 完善
        </button>
      </div>
      {(notice || generation.error) && (
        <p className="drs-notice">{generation.error || notice}</p>
      )}
      <div className="drs-grid">
        {frameSlots.map((slot) => {
          const assetId = shot[slot.assetKey];
          const busy = generation.busyKey === slot.id;
          return (
            <article key={slot.id} className="drs-card">
              <div className="drs-media">
                {assetId ? (
                  <img src={mediaAssetUrl(assetId)} alt="" />
                ) : (
                  <span>待生成</span>
                )}
              </div>
              <div className="drs-card-body">
                <strong>{slot.label}</strong>
                <textarea
                  className="drs-textarea"
                  rows={3}
                  value={prompts[slot.id] ?? shot.promptOverrides?.[slot.promptSlot] ?? ""}
                  placeholder={defaultPrompt(slot)}
                  onChange={(event) =>
                    setPrompts((current) => ({ ...current, [slot.id]: event.target.value }))
                  }
                />
                <button
                  type="button"
                  className="drs-btn is-small is-primary"
                  disabled={busy || !imageModel}
                  onClick={() => void generate(slot)}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={13} />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  {busy ? `生成中 ${Math.round(generation.progress)}%` : assetId ? "重新生成" : "生成"}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <section className="drs-section">
        <h3>镜头产物</h3>
        <div className="drs-grid">
          <article className="drs-card">
            <div className="drs-media">
              {shot.videoAssetId ? (
                <video
                  src={mediaAssetUrl(shot.videoAssetId)}
                  controls
                  preload="metadata"
                />
              ) : (
                <span>视频待生成</span>
              )}
            </div>
            <div className="drs-card-body">
              <strong>视频</strong>
              <p className="drs-artifact-prompt">
                {shot.promptOverrides?.video || "还没有视频提示词"}
              </p>
            </div>
          </article>
          <article className="drs-card">
            <div className="drs-card-body">
              <strong>配音</strong>
              {shot.audioAssetId ? (
                <audio
                  src={mediaAssetUrl(shot.audioAssetId)}
                  controls
                  style={{ width: "100%" }}
                />
              ) : (
                <p>配音待生成</p>
              )}
              <p className="drs-artifact-prompt">
                {shot.promptOverrides?.audio || "还没有配音提示词"}
              </p>
            </div>
          </article>
        </div>
      </section>
    </section>
  );
}
