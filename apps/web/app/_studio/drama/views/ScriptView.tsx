"use client";

import { CheckCircle2, FilePenLine, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useDramaDocuments } from "../../../_features/drama/useDramaDocuments";
import type { StudioViewProps } from "../DramaStudio";

type Line = { kind: "action" | "cast" | "dialogue" | "text"; speaker?: string; text: string };
type Scene = { id: string; heading: string; lines: Line[] };
type Episode = { id: string; title: string; scenes: Scene[] };

const EPISODE = /^(?:#{1,4}\s*)?(第\s*\d+\s*集.*)$/;
const SCENE = /^(?:#{1,4}\s*)?((?:场次|场景|场)\s*\d+.*)$/;
const SPEAKER = /^([^：:\s]{1,12})[：:]\s*(.+)$/;

function parse(content: string): Episode[] {
  const episodes: Episode[] = [];
  let episode: Episode | null = null;
  let scene: Scene | null = null;
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const episodeMatch = line.match(EPISODE);
    if (episodeMatch) {
      episode = { id: `episode-${episodes.length + 1}`, title: episodeMatch[1], scenes: [] };
      episodes.push(episode);
      scene = null;
      continue;
    }
    const sceneMatch = line.match(SCENE);
    if (sceneMatch) {
      const current: Episode =
        episode ?? { id: "episode-1", title: "第 1 集", scenes: [] };
      if (!episode) episodes.push(current);
      episode = current;
      scene = { id: `${current.id}-${current.scenes.length + 1}`, heading: sceneMatch[1], lines: [] };
      current.scenes.push(scene);
      continue;
    }
    const current: Episode =
      episode ?? { id: "episode-1", title: "第 1 集", scenes: [] };
    if (!episode) episodes.push(current);
    episode = current;
    if (!scene) {
      scene = { id: `${current.id}-1`, heading: "开场", lines: [] };
      current.scenes.push(scene);
    }
    const classified = classify(line);
    if (classified.text) scene.lines.push(classified);
  }
  return episodes.filter((item) => item.scenes.length);
}

function classify(line: string): Line {
  if (line.startsWith("动作")) return { kind: "action", text: strip(line) };
  if (line.startsWith("角色")) return { kind: "cast", text: strip(line) };
  if (line.startsWith("对白")) {
    const body = strip(line);
    const speaker = body.match(SPEAKER);
    return speaker
      ? { kind: "dialogue", speaker: speaker[1], text: speaker[2] }
      : { kind: "dialogue", text: body };
  }
  const speaker = line.match(SPEAKER);
  if (speaker) return { kind: "dialogue", speaker: speaker[1], text: speaker[2] };
  return { kind: "text", text: line };
}

function strip(line: string) {
  return line.replace(/^(动作|角色|对白)\s*[：:]\s*/, "").trim();
}

export function ScriptView({ project, document: doc, onAskAgent }: StudioViewProps) {
  const documents = useDramaDocuments(project.id);
  const script = documents.documents.find((item) => item.kind === "script") ?? null;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const approved = script?.status === "approved";
  const content = script?.content ?? "";
  const episodes = useMemo(() => parse(content), [content]);

  useEffect(() => {
    setDraft(content);
  }, [content]);

  if (!script && !editing) {
    return (
      <section className="drs-empty">
        <Sparkles size={26} />
        <h2>还没有剧本</h2>
        <p>告诉 Agent 你想讲什么，它会写出分集剧本。你也可以自己写，写完再让它润色。</p>
        <div className="drs-card-actions">
          <button
            type="button"
            className="drs-btn is-primary"
            onClick={() =>
              onAskAgent("请读取故事方向和设定，写出分集剧本，自审后把可确认的版本交给我。")
            }
          >
            <Sparkles size={15} /> 让 Agent 写剧本
          </button>
          <button type="button" className="drs-btn" onClick={() => setEditing(true)}>
            <FilePenLine size={15} /> 我自己写
          </button>
        </div>
      </section>
    );
  }

  return (
    <>
      <header className="drs-head">
        <div>
          <h2>剧本</h2>
          <p>
            {episodes.length} 集 ·{" "}
            {episodes.reduce((total, item) => total + item.scenes.length, 0)} 场
            {approved ? " · 已定稿" : ""}
          </p>
        </div>
        <div>
          <button
            type="button"
            className="drs-btn"
            onClick={() =>
              onAskAgent("请修订当前剧本，补齐分集、场次、动作和对白，并自审。")
            }
          >
            <Sparkles size={14} /> 让 Agent 修订
          </button>
          {!approved && (
            <button type="button" className="drs-btn" onClick={() => setEditing((value) => !value)}>
              <FilePenLine size={14} /> {editing ? "回到阅读" : "编辑"}
            </button>
          )}
          {!approved && script && !editing && (
            <button
              type="button"
              className="drs-btn is-primary"
              onClick={() => {
                void documents.approve(script.id);
                setNotice("已定稿");
              }}
            >
              <CheckCircle2 size={14} /> 确认定稿
            </button>
          )}
        </div>
      </header>

      {notice && <p className="drs-notice">{notice}</p>}

      {editing && !approved ? (
        <div className="drs-card">
          <div className="drs-card-body">
            <textarea
              className="drs-textarea"
              rows={22}
              value={draft}
              placeholder={"第 1 集\n\n场次 1｜内景｜地点｜夜\n\n动作：\n\n对白：角色：台词"}
              onChange={(event) => setDraft(event.target.value)}
            />
            <div className="drs-card-actions">
              <button
                type="button"
                className="drs-btn is-primary"
                disabled={documents.saving || !draft.trim()}
                onClick={async () => {
                  const saved = await documents.save("script", script?.title ?? "剧本", draft);
                  setNotice(saved ? "已保存" : documents.notice || "保存失败");
                  if (saved) setEditing(false);
                }}
              >
                保存剧本
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="drs-paper">
          {episodes.map((episode) => (
            <section key={episode.id} className="drs-section">
              <h3>{episode.title}</h3>
              {episode.scenes.map((scene) => (
                <article key={scene.id} className="drs-card drs-scene">
                  <header>{scene.heading}</header>
                  {scene.lines.map((line, index) =>
                    line.kind === "dialogue" ? (
                      <div key={index} className="drs-dialogue">
                        <span>{line.speaker ?? "对白"}</span>
                        <p>{line.text}</p>
                      </div>
                    ) : (
                      <p key={index}>{line.text}</p>
                    ),
                  )}
                </article>
              ))}
            </section>
          ))}
          {!episodes.length && <p className="drs-notice">剧本还没有内容。</p>}
        </div>
      )}

      {doc.script.storyBible && (
        <section className="drs-section">
          <h3>故事设定</h3>
          <div className="drs-card">
            <div className="drs-card-body">
              <pre className="drs-json" style={{ background: "transparent", color: "inherit", padding: 0 }}>
                {doc.script.storyBible}
              </pre>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
