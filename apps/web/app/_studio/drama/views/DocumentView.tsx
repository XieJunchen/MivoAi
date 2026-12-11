"use client";

import { CircleAlert, FileJson, Film } from "lucide-react";
import { useState } from "react";
import { mediaAssetUrl } from "../../../_features/media/api";
import type { StudioViewProps } from "../DramaStudio";

/**
 * Overview answers one question: what does each episode look like right now.
 * Title, aspect ratio and stage already live in the persistent header, so this
 * view never repeats them. Progress bars and per-kind totals belong to the
 * modules that own them.
 */
export function DocumentView({ document: doc, onOpenModule }: StudioViewProps) {
  const [showJson, setShowJson] = useState(false);
  const production = doc.production;
  const issues = production.audit.issues.slice(0, 3);

  return (
    <>
      <header className="drs-head">
        <div>
          <h2>分集</h2>
          <p>
            {production.finalVideo.exportedEpisodes}/
            {production.finalVideo.totalEpisodes} 集已导出
            {doc.agent.nextActions[0]
              ? ` · 下一步：${doc.agent.nextActions[0]}`
              : ""}
          </p>
        </div>
        <div>
          <button
            type="button"
            className="drs-btn"
            onClick={() => setShowJson((value) => !value)}
          >
            <FileJson size={14} /> {showJson ? "看内容" : "看 JSON"}
          </button>
        </div>
      </header>

      {showJson ? (
        <pre className="drs-json">{JSON.stringify(doc, null, 2)}</pre>
      ) : (
        <>
          <div className="drs-grid">
            {production.episodes.map((episode) => {
              const shots = episode.scenes.flatMap((scene) => scene.shots);
              const videos = shots.filter((shot) =>
                shot.artifacts.some(
                  (item) => item.role === "video" && item.result,
                ),
              ).length;
              const cover = shots
                .flatMap((shot) => shot.artifacts)
                .find((item) => item.role === "first_frame" && item.result)
                ?.result?.assetId;
              return (
                <article key={episode.id} className="drs-card">
                  <div className="drs-media">
                    {cover ? (
                      <img src={mediaAssetUrl(cover)} alt="" />
                    ) : (
                      <span>
                        <Film size={18} />
                      </span>
                    )}
                    <span className="drs-media-badge">
                      {formatTime(episode.timeline.durationSeconds)}
                    </span>
                  </div>
                  <div className="drs-card-body">
                    <strong>{episode.title}</strong>
                    <small>
                      {shots.length} 个镜头 · {videos} 个有视频 ·{" "}
                      {episode.finalArtifact ? "已导出" : "未导出"}
                    </small>
                    <div className="drs-card-actions">
                      <button
                        type="button"
                        className="drs-btn is-small"
                        onClick={() => onOpenModule?.("storyboard")}
                      >
                        看分镜
                      </button>
                      <button
                        type="button"
                        className="drs-btn is-small"
                        onClick={() => onOpenModule?.("edit")}
                      >
                        去剪辑
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {issues.length > 0 && (
            <section className="drs-section">
              <h3>
                待处理<span>{production.audit.issues.length}</span>
              </h3>
              <div className="drs-card">
                <div className="drs-card-body">
                  {issues.map((issue, index) => (
                    <p key={`${issue.code}-${index}`} className="drs-blocker">
                      <CircleAlert size={13} /> {issue.message}
                    </p>
                  ))}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

function formatTime(seconds: number) {
  const value = Math.max(0, Math.round(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
