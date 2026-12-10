"use client";

import "@xyflow/react/dist/style.css";
import "./mivoDramaWorkspace.css";
import "../mivoDesign.css";

import {
  Bot,
  Clapperboard,
  FolderOpen,
  Layers3,
  LayoutGrid,
  ListTodo,
  Plus,
  RefreshCw,
  SquarePlus,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { productionCards } from "../_features/drama/canvas";
import type {
  CreateDramaProjectInput,
  DramaProject,
} from "../_features/drama/types";
import { useCanvasProduction } from "../_features/drama/useCanvasProduction";
import { useDramaCanvas } from "../_features/drama/useDramaCanvas";
import { useDramaProjects } from "../_features/drama/useDramaProjects";
import { MivoDramaAgent, type AgentReference } from "./mivoDramaAgent";
import { MivoDramaCanvas } from "./mivoDramaCanvas";
import { MivoSelect } from "../_components/ui/MivoSelect";

type Projects = ReturnType<typeof useDramaProjects>;
type Panel = "nodes" | "add";

export function MivoDramaWorkspace() {
  const drama = useDramaProjects();
  const [creating, setCreating] = useState(false);

  if (drama.project && !creating) {
    return (
      <ProjectEditor
        key={drama.project.id}
        project={drama.project}
        drama={drama}
        onNew={() => setCreating(true)}
      />
    );
  }

  return (
    <WorkspaceFrame
      drama={drama}
      onSelect={(id) => {
        drama.selectProject(id);
        setCreating(false);
      }}
    >
      <div className="drama-project-start">
        {drama.loading && !creating ? (
          <p role="status">正在加载项目…</p>
        ) : (
          <ProjectForm
            busy={drama.saving}
            notice={drama.notice}
            onRetry={drama.notice ? () => void drama.refresh() : undefined}
            onCancel={drama.project ? () => setCreating(false) : undefined}
            onCreate={async (input) => {
              if (await drama.create(input)) setCreating(false);
            }}
          />
        )}
      </div>
    </WorkspaceFrame>
  );
}

function ProjectEditor({
  project,
  drama,
  onNew,
}: {
  project: DramaProject;
  drama: Projects;
  onNew: () => void;
}) {
  const canvas = useDramaCanvas(project.id);
  const artifacts = useCanvasProduction(project.id);
  const [openPanel, setOpenPanel] = useState<Panel | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [agentOpen, setAgentOpen] = useState<boolean | null>(null);
  const [reference, setReference] = useState<AgentReference | null>(null);
  const cards = useMemo(
    () =>
      productionCards(
        project,
        artifacts.documents,
        artifacts.episodes,
        artifacts.entities,
      ),
    [project, artifacts.documents, artifacts.episodes, artifacts.entities],
  );
  const stateLabel =
    canvas.state.kind === "saving"
      ? "正在保存…"
      : canvas.state.kind === "ready"
        ? "已保存"
        : canvas.state.kind === "loading"
          ? "正在加载…"
          : "保存需处理";

  function toggleAgent() {
    setAgentOpen(
      (open) => !(open ?? window.matchMedia("(min-width: 860px)").matches),
    );
  }

  return (
    <WorkspaceFrame
      drama={drama}
      project={project}
      onSelect={drama.selectProject}
      onNew={onNew}
      panel={openPanel}
      onPanel={(panel) =>
        setOpenPanel((current) => (current === panel ? null : panel))
      }
      lockNavigation={canvas.unsaved}
      canvasReady={Boolean(canvas.snapshot)}
      actions={
        <>
          <span className="drama-save-status" role="status">
            {stateLabel}
          </span>
          <button
            type="button"
            className="drama-editor-button"
            onClick={toggleAgent}
          >
            <Bot size={16} /> Agent
          </button>
          <Link
            className="drama-editor-button drama-editor-primary"
            href={`/drama/production?project=${encodeURIComponent(project.id)}&stage=timeline`}
            onNavigate={(event) => {
              if (canvas.unsaved) event.preventDefault();
            }}
            aria-disabled={canvas.unsaved}
          >
            <Clapperboard size={15} /> 字幕与成片
          </Link>
        </>
      }
    >
      <div
        className="drama-editor-body"
        data-agent={agentOpen === null ? "auto" : agentOpen ? "open" : "closed"}
      >
        <div className="drama-graph-surface">
          {canvas.snapshot ? (
            <MivoDramaCanvas
              projectId={project.id}
              snapshot={canvas.snapshot}
              cards={cards}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onContext={(card) => {
                if (!card) return;
                setReference({
                  title: card.title,
                  description: card.description,
                  stage: card.production?.stage,
                });
                setAgentOpen(true);
              }}
              onCommit={canvas.commit}
              openPanel={openPanel}
              onPanelChange={setOpenPanel}
              unsaved={canvas.unsaved}
              locked={canvas.state.kind === "conflict"}
            />
          ) : (
            <div className="drama-canvas-loading">
              <p role="status">
                {canvas.state.kind === "loading"
                  ? "正在加载画布…"
                  : "画布暂时无法打开"}
              </p>
            </div>
          )}
          {"message" in canvas.state && (
            <div className="drama-editor-notice" role="alert">
              <span>{canvas.state.message}</span>
              <button
                type="button"
                onClick={() => {
                  if (canvas.state.kind === "saveError")
                    void canvas.savePending();
                  else {
                    setSelectedId(null);
                    canvas.reload({ discardLocalChanges: true });
                  }
                }}
              >
                {canvas.state.kind === "conflict"
                  ? "丢弃本地修改并重载"
                  : "重试"}
              </button>
            </div>
          )}
          {artifacts.notice && !("message" in canvas.state) && (
            <div className="drama-editor-notice" role="status">
              <span>制作数据读取失败：{artifacts.notice}</span>
              <button type="button" onClick={artifacts.refresh}>
                重试
              </button>
            </div>
          )}
        </div>
        <MivoDramaAgent
          project={project}
          reference={reference}
          clearReference={() => setReference(null)}
          onWorkspaceChanged={() => {
            artifacts.refresh();
            canvas.reload();
          }}
          onClose={() => setAgentOpen(false)}
          unsaved={canvas.unsaved}
        />
      </div>
    </WorkspaceFrame>
  );
}

function WorkspaceFrame({
  drama,
  project,
  onSelect,
  onNew,
  panel,
  onPanel,
  lockNavigation,
  canvasReady,
  actions,
  children,
}: {
  drama: Projects;
  project?: DramaProject;
  onSelect: (id: string) => void;
  onNew?: () => void;
  panel?: Panel | null;
  onPanel?: (panel: Panel) => void;
  lockNavigation?: boolean;
  canvasReady?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const links = [
    { href: "/assets", label: "素材库", icon: FolderOpen },
    { href: "/tasks", label: "任务", icon: ListTodo },
    { href: "/models", label: "模型", icon: Workflow },
  ];
  return (
    <main className="drama-editor">
      <header className="drama-editor-header">
        <Link
          className="drama-editor-home"
          href="/"
          aria-label="MivoAi 首页"
          onNavigate={(event) => {
            if (lockNavigation) event.preventDefault();
          }}
        >
          <LayoutGrid size={18} />
        </Link>
        <div className="drama-editor-title">
          {drama.projects.length ? (
            <MivoSelect
              menuClassName="drama-canvas-select-menu"
              className="drama-project-select"
              ariaLabel="切换短剧项目"
              value={project?.id ?? ""}
              options={drama.projects.map((item) => ({ value: item.id, label: item.title }))}
              placeholder="选择项目"
              disabled={lockNavigation || drama.saving}
              onChange={onSelect}
            />
          ) : (
            <span>短剧工作台</span>
          )}
          {project && (
            <span className="drama-canvas-tab">
              <Layers3 size={13} /> 画布
            </span>
          )}
          {project && (
            <button
              type="button"
              disabled={lockNavigation}
              aria-label="新建短剧项目"
              title="新建项目"
              onClick={onNew}
            >
              <Plus size={16} />
            </button>
          )}
        </div>
        <div className="drama-editor-actions">{actions}</div>
      </header>
      <nav className="drama-editor-rail" aria-label="画布工具">
        <button
          type="button"
          aria-pressed={panel === "nodes"}
          disabled={!canvasReady}
          onClick={() => onPanel?.("nodes")}
        >
          <Layers3 size={18} />
          节点
        </button>
        <button
          type="button"
          aria-pressed={panel === "add"}
          disabled={!canvasReady}
          onClick={() => onPanel?.("add")}
        >
          <SquarePlus size={18} />
          添加
        </button>
        {links.map(({ href, label, icon: Icon }) => (
          <Link
            href={href}
            key={href}
            onNavigate={(event) => {
              if (lockNavigation) event.preventDefault();
            }}
            aria-disabled={lockNavigation}
          >
            <Icon size={18} />
            {label}
          </Link>
        ))}
      </nav>
      <div className="drama-editor-stage">{children}</div>
    </main>
  );
}

function ProjectForm({
  busy,
  notice,
  onRetry,
  onCancel,
  onCreate,
}: {
  busy: boolean;
  notice: string;
  onRetry?: () => void;
  onCancel?: () => void;
  onCreate: (input: CreateDramaProjectInput) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [idea, setIdea] = useState("");
  const [format, setFormat] = useState("9:16");
  const [visualStyle, setVisualStyle] = useState("电影写实");
  return (
    <form
      className="drama-project-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (idea.trim() && !busy)
          void onCreate({
            title: title.trim() || undefined,
            idea: idea.trim(),
            format,
            visualStyle,
          });
      }}
    >
      <header>
        <Clapperboard size={23} strokeWidth={1.6} />
        <h1>新建短剧项目</h1>
      </header>
      <label>
        项目名称
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={160}
          placeholder="可选，默认取自故事创意"
        />
      </label>
      <label>
        故事创意
        <textarea
          value={idea}
          onChange={(event) => setIdea(event.target.value)}
          required
          maxLength={12000}
          rows={4}
          placeholder="从一句故事梗概开始…"
        />
      </label>
      <div className="drama-project-fields">
        <label>
          画幅
          <MivoSelect
            menuClassName="drama-canvas-select-menu"
            ariaLabel="画幅"
            value={format}
            options={[
              { value: "9:16", label: "9:16 竖屏" },
              { value: "16:9", label: "16:9 横屏" },
              { value: "1:1", label: "1:1 方形" },
            ]}
            onChange={setFormat}
          />
        </label>
        <label>
          视觉风格
          <MivoSelect
            menuClassName="drama-canvas-select-menu"
            ariaLabel="视觉风格"
            value={visualStyle}
            options={["电影写实", "东方古风", "悬疑冷调", "都市情感"].map((item) => ({ value: item, label: item }))}
            onChange={setVisualStyle}
          />
        </label>
      </div>
      {notice && (
        <p role="alert">
          {notice}{" "}
          {onRetry && (
            <button type="button" onClick={onRetry}>
              <RefreshCw size={13} /> 重新加载项目
            </button>
          )}
        </p>
      )}
      <footer>
        {onCancel && (
          <button
            type="button"
            className="drama-editor-button"
            onClick={onCancel}
            disabled={busy}
          >
            返回画布
          </button>
        )}
        <button
          type="submit"
          className="drama-editor-button drama-editor-primary"
          disabled={busy || !idea.trim()}
        >
          {busy ? "正在创建…" : "创建画布"}
        </button>
      </footer>
    </form>
  );
}
