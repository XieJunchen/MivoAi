"use client";

import { CheckCircle2, ExternalLink, Film, Sparkles } from "lucide-react";
import { mediaAssetUrl } from "../../../_features/media/api";
import type { StudioViewProps } from "../DramaStudio";

export function FinalView({
  document: doc,
  episodes,
  onAskAgent,
  onOpenEdit,
}: StudioViewProps & { onOpenEdit: () => void }) {
  const exported = episodes.filter((episode) => episode.exportAssetId).length;

  if (!episodes.length) {
    return (
      <section className="drs-empty">
        <Film size={26} />
        <h2>还没有成片</h2>
        <p>先完成剧本和分镜，再在剪辑里合成整集，成片会出现在这里。</p>
        <button
          type="button"
          className="drs-btn is-primary"
          onClick={() =>
            onAskAgent("请先规划分集、场次和镜头，不要直接启动图片或视频生成。")
          }
        >
          <Sparkles size={15} /> 让 Agent 规划分集
        </button>
      </section>
    );
  }

  return (
    <>
      <header className="drs-head">
        <div>
          <h2>成片</h2>
          <p>
            {exported} / {episodes.length} 集已导出 ·{" "}
            {formatDuration(doc.production.targets.totalDurationSeconds)} 目标时长
          </p>
        </div>
      </header>

      <div className="drs-grid">
        {episodes.map((episode) => {
          const shots = episode.scenes.flatMap((scene) => scene.shots);
          const duration = shots.reduce(
            (total, shot) => total + Math.max(0.1, shot.durationSeconds),
            0,
          );
          return (
            <article key={episode.id} className="drs-card">
              <div className="drs-media" style={{ aspectRatio: "16/9" }}>
                {episode.exportAssetId ? (
                  <video src={mediaAssetUrl(episode.exportAssetId)} controls preload="metadata" />
                ) : (
                  <span>尚未导出</span>
                )}
              </div>
              <div className="drs-card-body">
                <strong>
                  第 {episode.episodeNumber} 集 · {episode.title}
                </strong>
                <small>
                  {formatDuration(duration)} · {shots.length} 个镜头 ·{" "}
                  {shots.filter((shot) => shot.videoAssetId).length} 个有视频
                </small>
                <div className="drs-card-actions">
                  {episode.exportAssetId ? (
                    <>
                      <a
                        className="drs-btn is-small"
                        href={mediaAssetUrl(episode.exportAssetId)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={13} /> 打开成片
                      </a>
                      <span
                        style={{
                          display: "inline-flex",
                          gap: 4,
                          alignItems: "center",
                          color: "var(--ok)",
                          fontSize: "var(--font-xs)",
                        }}
                      >
                        <CheckCircle2 size={13} /> 已导出
                      </span>
                    </>
                  ) : (
                    <button type="button" className="drs-btn is-small is-primary" onClick={onOpenEdit}>
                      去剪辑合成
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

function formatDuration(seconds: number) {
  const value = Math.max(0, Math.round(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
