"use client";

import "../../mivoDesign.css";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Clock3,
  FolderKanban,
  Image as ImageIcon,
  Plus,
  ScrollText,
  Sparkles,
  SplitSquareVertical,
  WandSparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { dramaStages } from "../../_features/drama/productionStages";
import { useDramaProduction } from "../../_features/drama/useDramaProduction";
import { useDramaProjects } from "../../_features/drama/useDramaProjects";
import { DramaStudio } from "../../_studio/drama/DramaStudio";
import { ThemeProvider } from "../shell/ThemeProvider";
import { DramaAgentPanel } from "./DramaAgentPanel";
import { DramaCanvasBoard } from "./DramaCanvasBoard";
import { DramaScopeNavigator } from "./DramaScopeNavigator";

const styles = ["电影写实", "东方古风", "悬疑冷调", "都市情感"];
const storySeeds = [
  {
    label: "古风悬疑",
    idea: "一位宋朝公主发现宫廷画师偷偷记录了她的另一重身份，她必须在身份暴露前找回被改写的记忆。",
    style: "东方古风",
    format: "9:16",
  },
  {
    label: "都市反转",
    idea: "一个每天替别人道歉的客服，意外收到一封来自未来、收件人是自己的道歉信。",
    style: "都市情感",
    format: "9:16",
  },
  {
    label: "冷调犯罪",
    idea: "雨夜里，一名失忆刑警在案发现场发现了自己的指纹，而监控中的凶手正向他发出求救。",
    style: "悬疑冷调",
    format: "16:9",
  },
] as const;

export function DramaWorkbench({
  initialProjectId,
  initialStage,
}: {
  initialProjectId?: string;
  initialStage?: string;
}) {
  const drama = useDramaProjects(initialProjectId);
  const production = useDramaProduction(drama.project?.id ?? null);
  const [idea, setIdea] = useState("");
  const [format, setFormat] = useState("9:16");
  const [style, setStyle] = useState(styles[0]);
  const [creating, setCreating] = useState(false);
  const [viewMode, setViewMode] = useState<"canvas" | "flow">(
    initialStage ? "flow" : "canvas",
  );
  const [flowStage, setFlowStage] = useState(initialStage);
  const [canvasScope, setCanvasScope] = useState<"global" | "episode">(
    "global",
  );
  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(
    null,
  );
  const [embeddedAgentPrompt, setEmbeddedAgentPrompt] = useState("");
  const [mobileAgentOpen, setMobileAgentOpen] = useState(false);
  const [workspaceVersion, setWorkspaceVersion] = useState(0);
  const [agentContext, setAgentContext] = useState<{
    scope: "global" | "episode" | "stage";
    episodeId: string | null;
    episodeTitle: string | null;
  }>({ scope: "global", episodeId: null, episodeTitle: null });

  const project = drama.project;
  const activeStage = project?.activeStage ?? dramaStages[0].id;
  const selected =
    dramaStages.find((stage) => stage.id === activeStage) ?? dramaStages[0];

  useEffect(() => {
    if (!workspaceVersion) return;
    void production.refresh();
    void drama.refresh();
    // The token is emitted once after a mutating Agent tool completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceVersion]);

  async function createDraft() {
    const normalized = idea.trim();
    if (!normalized) return;
    const created = await drama.create({
      idea: normalized,
      format,
      visualStyle: style,
    });
    if (created) {
      setCreating(false);
      setIdea("");
    }
  }

  function beginNewProject() {
    drama.selectProject(null);
    setCreating(true);
    setIdea("");
  }

  function openAgentForStage(
    context?: string,
    mode: "append" | "replace" = "append",
  ) {
    if (!project) return;
    const prompt =
      mode === "replace"
        ? (context?.trim() ?? "")
        : [
            `继续 MivoAi 短剧项目「${project.title}」，当前阶段是 ${selected.label}（${activeStage}）。`,
            context || "",
            "请先读取项目真实状态，再直接完成本阶段专业草稿、自审并修复明显问题，把可审核的版本和关键取舍交给我。",
            "不要停下来让我逐项配置专业内容，只在重大不可逆分歧、内容边界、版权和成本上问我。",
            `项目 ID：${project.id}`,
          ]
            .filter(Boolean)
            .join("\n");
    setEmbeddedAgentPrompt(prompt);
  }

  function selectGlobalScope() {
    setCanvasScope("global");
    setViewMode("canvas");
    setAgentContext({ scope: "global", episodeId: null, episodeTitle: null });
  }

  function selectEpisodeScope(episodeId: string) {
    const episode = production.episodes.find((item) => item.id === episodeId);
    setSelectedEpisodeId(episodeId);
    setCanvasScope("episode");
    setViewMode("canvas");
    setAgentContext({
      scope: "episode",
      episodeId,
      episodeTitle: episode?.title ?? null,
    });
  }

  function selectStageScope(stageId: string) {
    setFlowStage(stageId);
    setViewMode("flow");
    setAgentContext({
      scope: "stage",
      episodeId: selectedEpisodeId,
      episodeTitle:
        production.episodes.find((episode) => episode.id === selectedEpisodeId)
          ?.title ?? null,
    });
  }

  function openCanvasStage(stage: string) {
    selectStageScope(stage);
  }

  function openCanvasShot(_shotId: string, stage: string) {
    selectStageScope(stage);
  }

  return (
    <ThemeProvider>
      <main className="drama-studio-page">
        <h1 className="visually-hidden">短剧制作</h1>
      {!project || creating ? (
        <>
          <section className="drama-quickstart">
            <div className="drama-quickstart-copy">
              <span className="eyebrow">
                <Sparkles size={13} />
                AI 短剧制作台
              </span>
              <h2>
                把一个念头，
                <em>拍成一部短剧。</em>
              </h2>
              <p>
                从故事方向开始，Agent 会协助你完成设定、剧本、资产、分镜和成片。
                每一步都有版本与人工确认。
              </p>
              <div className="drama-quickstart-flow">
                <article>
                  <span>01</span>
                  <div>
                    <strong>建立故事</strong>
                    <small>梳理人物、冲突与世界观</small>
                  </div>
                </article>
                <i />
                <article>
                  <span>02</span>
                  <div>
                    <strong>拆解镜头</strong>
                    <small>统一角色、场景与视觉资产</small>
                  </div>
                </article>
                <i />
                <article>
                  <span>03</span>
                  <div>
                    <strong>合成成片</strong>
                    <small>配音、字幕、时间线与导出</small>
                  </div>
                </article>
              </div>
              <div className="drama-quickstart-examples">
                <span>没有灵感？试试这些故事种子</span>
                <div>
                  {storySeeds.map((seed) => (
                    <button
                      key={seed.label}
                      type="button"
                      onClick={() => {
                        setIdea(seed.idea);
                        setStyle(seed.style);
                        setFormat(seed.format);
                      }}
                    >
                      {seed.label}
                      <ArrowRight size={13} />
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="drama-launch-card">
              <div className="drama-launch-card-head">
                <div>
                  <span>
                    <Clapperboard size={15} /> 新建短剧
                  </span>
                  <strong>从一个故事种子开始</strong>
                </div>
                <small>设置可以随时调整</small>
              </div>
              <label>
                <span className="drama-launch-field-head">
                  <strong>你的一句话故事</strong>
                  <small>{idea.length} / 180</small>
                </span>
                <textarea
                  value={idea}
                  onChange={(event) => setIdea(event.target.value)}
                  maxLength={180}
                  placeholder="例如：一位宋朝公主发现宫廷画师偷偷记录了她的另一重身份……"
                  rows={4}
                />
              </label>
              <div className="drama-launch-options">
                <label>
                  <span>画幅</span>
                  <select
                    value={format}
                    onChange={(event) => setFormat(event.target.value)}
                  >
                    <option value="9:16">9:16 竖屏</option>
                    <option value="16:9">16:9 横屏</option>
                    <option value="1:1">1:1 方形</option>
                  </select>
                </label>
                <label>
                  <span>视觉风格</span>
                  <select
                    value={style}
                    onChange={(event) => setStyle(event.target.value)}
                  >
                    {styles.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                className="drama-launch-button"
                type="button"
                disabled={!idea.trim() || drama.saving}
                onClick={() => void createDraft()}
              >
                {drama.saving ? (
                  <Clock3 size={17} />
                ) : (
                  <WandSparkles size={17} />
                )}
                {drama.saving ? "正在创建项目…" : "创建短剧项目"}
                <ArrowRight size={16} />
              </button>
              <div className="drama-launch-meta">
                <span>
                  <CheckCircle2 size={13} /> 自动保存项目上下文
                </span>
                <span>
                  <Clock3 size={13} /> 稍后仍可调整
                </span>
              </div>
              {drama.notice && (
                <p className="drama-inline-notice">{drama.notice}</p>
              )}
            </div>
          </section>
          <section className="drama-start-roadmap">
            <div className="drama-start-roadmap-head">
              <div>
                <span className="eyebrow">制作方式</span>
                <h2>从想法到成片，每一步都可追踪</h2>
              </div>
              <p>Agent 负责起草和执行，导演负责选择、审批和锁定版本。</p>
            </div>
            <div className="drama-start-roadmap-grid">
              <article>
                <span>
                  <ScrollText size={18} />
                </span>
                <strong>剧本结构化</strong>
                <p>把灵感拆成故事圣经、分集大纲、场次与正式剧本。</p>
              </article>
              <article>
                <span>
                  <ImageIcon size={18} />
                </span>
                <strong>资产一致性</strong>
                <p>角色、服装、场景和道具版本化，多个镜头共享同一套资产。</p>
              </article>
              <article>
                <span>
                  <SplitSquareVertical size={18} />
                </span>
                <strong>逐镜生成</strong>
                <p>镜头拆解后自动选择文生视频、参考视频或首尾帧工作流。</p>
              </article>
              <article>
                <span>
                  <Clapperboard size={18} />
                </span>
                <strong>审批与合成</strong>
                <p>字幕、配音、转场和整集合成都以已锁定版本为基础。</p>
              </article>
            </div>
          </section>
        </>
      ) : (
        <div
          className={`drama-split-layout${viewMode === "flow" ? " is-studio" : ""}`}
        >
          <div className="drama-main-column">
            <section className={`drama-project-command ${viewMode}`}>
              <div className="drama-project-identity">
                <Link
                  href="/drama"
                  className="drama-production-back"
                  aria-label="返回项目画布"
                >
                  <ArrowLeft size={15} />
                  画布
                </Link>
                <span>
                  <Clapperboard size={18} />
                </span>
                <div>
                  <small>短剧工作台</small>
                  <strong>{project.title}</strong>
                </div>
              </div>
              <div className="drama-command-actions">
                <div className="drama-view-switch">
                  <button
                    className={viewMode === "canvas" ? "active" : ""}
                    type="button"
                    onClick={() => setViewMode("canvas")}
                  >
                    <FolderKanban size={14} /> 画布
                  </button>
                  <button
                    className={viewMode === "flow" ? "active" : ""}
                    type="button"
                    onClick={() => setViewMode("flow")}
                  >
                    <SplitSquareVertical size={14} /> 制作
                  </button>
                </div>
                <span>{project.format}</span>
                <span>{project.visualStyle}</span>
                <button type="button" onClick={beginNewProject}>
                  <Plus size={14} /> 新项目
                </button>
                <button
                  className="drama-mobile-agent-toggle"
                  type="button"
                  onClick={() => setMobileAgentOpen(true)}
                >
                  <Sparkles size={14} /> Agent
                </button>
              </div>
            </section>

            {viewMode === "canvas" ? (
              <section className="drama-live-workspace is-canvas">
                <DramaScopeNavigator
                  projectTitle={project.title}
                  episodes={production.episodes}
                  scope={canvasScope}
                  selectedEpisodeId={selectedEpisodeId}
                  activeStage={activeStage}
                  onGlobal={selectGlobalScope}
                  onEpisode={selectEpisodeScope}
                  onStage={selectStageScope}
                />
                <div className="drama-live-center">
                  <DramaCanvasBoard
                    projectId={project.id}
                    projectTitle={project.title}
                    visualStyle={project.visualStyle}
                    activeStage={activeStage}
                    scope={canvasScope}
                    selectedEpisodeId={selectedEpisodeId}
                    onScopeChange={setCanvasScope}
                    onSelectEpisode={setSelectedEpisodeId}
                    onOpenStage={openCanvasStage}
                    onOpenShot={openCanvasShot}
                    onOpenAgent={openAgentForStage}
                    onScopeContextChange={setAgentContext}
                    refreshToken={workspaceVersion}
                  />
                </div>
              </section>
            ) : (
              <DramaStudio
                key={flowStage ?? "studio"}
                project={project}
                initialStage={flowStage}
                onOpenCanvas={() => setViewMode("canvas")}
              />
            )}
          </div>

          {viewMode === "canvas" && (
            <div
              className={`drama-agent-column ${
                mobileAgentOpen ? "mobile-open" : ""
              }`}
            >
              <button
                className="drama-mobile-agent-close"
                type="button"
                onClick={() => setMobileAgentOpen(false)}
              >
                关闭 Agent <X size={15} />
              </button>
              <DramaAgentPanel
                projectId={project.id}
                projectTitle={project.title}
                episodeId={agentContext.episodeId}
                stageId={activeStage}
                scope={agentContext.scope}
                scopeLabel={
                  agentContext.scope === "global"
                    ? "全局项目"
                    : agentContext.scope === "episode"
                      ? `分集 · ${agentContext.episodeTitle ?? "未命名"}`
                      : `阶段 · ${selected.label}`
                }
                stageLabel={selected.label}
                threadKey={`mivo-drama-agent:${project.id}:${
                  agentContext.scope === "episode"
                    ? `episode:${agentContext.episodeId ?? "current"}`
                    : agentContext.scope === "stage"
                      ? `stage:${activeStage}`
                      : "global"
                }`}
                externalPrompt={embeddedAgentPrompt}
                onPromptConsumed={() => setEmbeddedAgentPrompt("")}
                onWorkspaceChanged={() =>
                  setWorkspaceVersion((version) => version + 1)
                }
              />
            </div>
          )}
        </div>
        )}
      </main>
    </ThemeProvider>
  );
}
