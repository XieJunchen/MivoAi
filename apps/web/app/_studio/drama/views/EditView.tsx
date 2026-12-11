"use client";

import { CheckCircle2, Film, LoaderCircle, Play, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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

export function EditView({
  project,
  episodes,
  episodeId,
  onEpisode,
  onAskAgent,
  refreshToken,
}: StudioViewProps) {
  const production = useDramaProduction(project.id);
  const library = useDramaAssets(project.id);
  const models = useModelSettings();
  const generation = useMediaTask();
  const [tab, setTab] = useState<"timeline" | "clips">("timeline");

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
  const videoModel = useMemo(
    () =>
      models.models.find(
        (model) =>
          model.capabilities.includes("video_generation") &&
          model.integrationStatus === "ready" &&
          model.configured,
      ) ?? null,
    [models.models],
  );

  if (!shots.length) {
    return (
      <section className="drs-empty">
        <Film size={26} />
        <h2>还没有镜头</h2>
        <p>镜头和首帧准备好之后，这里可以逐镜生成视频，再按顺序合成整集。</p>
        <button
          type="button"
          className="drs-btn is-primary"
          onClick={() =>
            onAskAgent("请先拆分镜头并生成首帧，再为每个镜头生成视频并合成整集。")
          }
        >
          <Sparkles size={15} /> 让 Agent 准备镜头
        </button>
      </section>
    );
  }

  async function generateVideo(shot: FlatShot) {
    if (!videoModel) return;
    const prompt = [
      shot.title,
      shot.description,
      shot.dialogue ? `对白：${shot.dialogue}` : "",
    ]
      .filter(Boolean)
      .join("。");
    const images = [
      ...(shot.firstFrameAssetId ? [shot.firstFrameAssetId] : []),
      ...library.entities
        .filter((entity) =>
          shot.entityReferences?.some((ref) => ref.entityId === entity.id),
        )
        .flatMap((entity) => (entity.primaryAssetId ? [entity.primaryAssetId] : [])),
    ];
    const assetId = await generation.run(`video-${shot.id}`, {
      providerId: videoModel.providerId,
      modelId: videoModel.id,
      taskType: "video_generation",
      prompt,
      images,
      parameters: {
        ...modelDefaults(videoModel),
        [promptKeyOf(videoModel)]: prompt,
      },
    });
    if (!assetId) return;
    await production.attachShotAssets(shot.id, {
      videoAssetId: assetId,
      status: "clip_ready",
    });
  }

  return (
    <>
      <header className="drs-head">
        <div>
          <h2>剪辑</h2>
          <p>
            {shots.length} 个镜头 · {shots.filter((shot) => shot.videoAssetId).length} 个已有视频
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
          <div className="drs-tabs">
            <button
              type="button"
              className={tab === "timeline" ? "active" : ""}
              onClick={() => setTab("timeline")}
            >
              时间线
            </button>
            <button
              type="button"
              className={tab === "clips" ? "active" : ""}
              onClick={() => setTab("clips")}
            >
              镜头视频
            </button>
          </div>
        </div>
      </header>

      {generation.error && <p className="drs-notice">{generation.error}</p>}

      {tab === "timeline" ? (
        <TimelinePane shots={shots} />
      ) : (
        <div className="drs-grid">
          {shots.map((shot, index) => {
            const busy = generation.busyKey === `video-${shot.id}`;
            return (
              <article key={shot.id} className="drs-card">
                <div className="drs-media">
                  {shot.videoAssetId ? (
                    <video src={mediaAssetUrl(shot.videoAssetId)} controls preload="metadata" />
                  ) : shot.firstFrameAssetId ? (
                    <img src={mediaAssetUrl(shot.firstFrameAssetId)} alt="" />
                  ) : (
                    <span>没有首帧</span>
                  )}
                </div>
                <div className="drs-card-body">
                  <strong>
                    {String(index + 1).padStart(2, "0")} · {shot.title}
                  </strong>
                  <small>{shot.sceneHeading}</small>
                  {shot.dialogue && <p>{shot.dialogue}</p>}
                  <div className="drs-card-actions">
                    <button
                      type="button"
                      className="drs-btn is-small is-primary"
                      disabled={busy || !videoModel}
                      onClick={() => void generateVideo(shot)}
                    >
                      {busy ? (
                        <LoaderCircle className="spin" size={13} />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      {busy
                        ? `生成中 ${Math.round(generation.progress)}%`
                        : shot.videoAssetId
                          ? "重新生成视频"
                          : "生成视频"}
                    </button>
                    {shot.videoAssetId && (
                      <span style={{ display: "inline-flex", gap: 4, alignItems: "center", color: "var(--ok)", fontSize: "var(--font-xs)" }}>
                        <CheckCircle2 size={13} /> 已生成
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

function TimelinePane({ shots }: { shots: FlatShot[] }) {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const timed = useMemo(() => {
    let cursor = 0;
    return shots.map((shot) => {
      const item = { ...shot, start: cursor };
      cursor += Math.max(0.1, shot.durationSeconds);
      return item;
    });
  }, [shots]);
  const total = timed.reduce((sum, shot) => sum + Math.max(0.1, shot.durationSeconds), 0);
  const index = Math.max(
    0,
    timed.findIndex((shot) => time < shot.start + Math.max(0.1, shot.durationSeconds)),
  );
  const current = timed[index];

  useEffect(() => {
    if (!playing || current?.videoAssetId) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now: number) {
      const delta = (now - last) / 1000;
      last = now;
      setTime((value) => Math.min(value + delta, total));
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, index, current?.videoAssetId, total]);

  useEffect(() => {
    if (playing && time >= total - 0.03) {
      setPlaying(false);
    }
  }, [time, playing, total]);

  function seek(seconds: number) {
    const target = Math.max(0, Math.min(seconds, total));
    setTime(target);
    const shot = timed.find((item) => target < item.start + Math.max(0.1, item.durationSeconds));
    const video = videoRef.current;
    if (video && shot?.videoAssetId && video.readyState >= 1) {
      video.currentTime = target - shot.start;
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="drs-card">
        <div className="drs-media" style={{ aspectRatio: "16/9", maxHeight: 340 }}>
          {current?.videoAssetId ? (
            <video
              key={current.id}
              ref={videoRef}
              src={mediaAssetUrl(current.videoAssetId)}
              playsInline
              onTimeUpdate={(event) => {
                if (playing) setTime(current.start + event.currentTarget.currentTime);
              }}
              onEnded={() => setTime(current.start + Math.max(0.1, current.durationSeconds))}
            />
          ) : (
            <span>{current ? "这个镜头还没有视频" : "没有镜头"}</span>
          )}
        </div>
        <div
          className="drs-card-body"
          style={{ display: "grid", gridTemplateColumns: "auto auto minmax(0,1fr)", gap: 12, alignItems: "center" }}
        >
          <button
            type="button"
            className="drs-btn is-primary"
            aria-label={playing ? "暂停" : "播放"}
            onClick={() => setPlaying((value) => !value)}
          >
            <Play size={14} /> {playing ? "暂停" : "播放"}
          </button>
          <span style={{ fontVariantNumeric: "tabular-nums", fontSize: "var(--font-xs)", color: "var(--muted)" }}>
            {formatTime(time)} / {formatTime(total)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(total, 0.1)}
            step={0.1}
            value={Math.min(time, total)}
            aria-label="播放进度"
            onChange={(event) => seek(Number(event.target.value))}
            style={{ width: "100%", accentColor: "var(--strong)" }}
          />
        </div>
      </div>

      <div className="drs-card">
        <div className="drs-card-body" style={{ display: "grid", gap: 8 }}>
          <div className="drs-tabs" style={{ alignSelf: "start" }}>
            {timed.map((shot, shotIndex) => (
              <button
                key={shot.id}
                type="button"
                className={shotIndex === index ? "active" : ""}
                onClick={() => seek(shot.start)}
                title={shot.title}
              >
                {String(shotIndex + 1).padStart(2, "0")}
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "56px minmax(0,1fr)", gap: 8, alignItems: "center" }}>
            <span style={{ fontSize: "var(--font-xs)", color: "var(--muted)" }}>画面</span>
            <div style={{ display: "flex", gap: 3 }}>
              {timed.map((shot) => (
                <button
                  key={shot.id}
                  type="button"
                  onClick={() => seek(shot.start)}
                  style={{
                    flexGrow: Math.max(0.1, shot.durationSeconds),
                    minWidth: 18,
                    height: 40,
                    border: shot === current ? "2px solid var(--strong)" : "1px solid var(--line)",
                    borderRadius: 8,
                    background: shot.videoAssetId ? "var(--subtle)" : "transparent",
                    cursor: "pointer",
                    overflow: "hidden",
                  }}
                >
                  {shot.firstFrameAssetId ? (
                    <img src={mediaAssetUrl(shot.firstFrameAssetId)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  ) : null}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "56px minmax(0,1fr)", gap: 8, alignItems: "center" }}>
            <span style={{ fontSize: "var(--font-xs)", color: "var(--muted)" }}>声音</span>
            <div style={{ display: "flex", gap: 3 }}>
              {timed.map((shot) => (
                <button
                  key={shot.id}
                  type="button"
                  onClick={() => seek(shot.start)}
                  style={{
                    flexGrow: Math.max(0.1, shot.durationSeconds),
                    minWidth: 18,
                    height: 22,
                    border: "1px solid var(--line)",
                    borderRadius: 6,
                    background: shot.audioAssetId ? "var(--subtle)" : "transparent",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatTime(seconds: number) {
  const value = Math.max(0, seconds);
  const minutes = Math.floor(value / 60);
  const rest = value - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(1).padStart(4, "0")}`;
}
