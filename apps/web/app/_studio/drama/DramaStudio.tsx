"use client";

import "./dramaStudio.css";

import {
  Clapperboard,
  FileJson,
  Film,
  Image as ImageIcon,
  MessageSquarePlus,
  ScrollText,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useChatSession } from "../../_features/chat/useChatSession";
import { buildDramaDocument } from "../../_features/drama/dramaDocument";
import type { DramaProject } from "../../_features/drama/types";
import { useDramaAssets } from "../../_features/drama/useDramaAssets";
import { useDramaDocuments } from "../../_features/drama/useDramaDocuments";
import { useDramaProduction } from "../../_features/drama/useDramaProduction";
import { useDramaToolUpdates } from "../../_features/drama/useDramaToolUpdates";
import { useHealthStatus } from "../../_features/health/useHealthStatus";
import { useModelSettings } from "../../_features/models/useModelSettings";
import { MivoChatComposer } from "../mivoChatComposer";
import { MivoMessages } from "../mivoMessages";
import { AssetsView } from "./views/AssetsView";
import { DocumentView } from "./views/DocumentView";
import { EditView } from "./views/EditView";
import { FinalView } from "./views/FinalView";
import { ScriptView } from "./views/ScriptView";
import { StoryboardView } from "./views/StoryboardView";

export type StudioModuleId =
  | "document"
  | "script"
  | "assets"
  | "storyboard"
  | "edit"
  | "final";

const modules: Array<{
  id: StudioModuleId;
  label: string;
  icon: typeof FileJson;
}> = [
  { id: "document", label: "全剧", icon: FileJson },
  { id: "script", label: "剧本", icon: ScrollText },
  { id: "assets", label: "资产", icon: ImageIcon },
  { id: "storyboard", label: "分镜", icon: Clapperboard },
  { id: "edit", label: "剪辑", icon: Film },
  { id: "final", label: "成片", icon: Sparkles },
];

export type StudioViewProps = {
  project: DramaProject;
  document: ReturnType<typeof buildDramaDocument>;
  episodes: ReturnType<typeof useDramaProduction>["episodes"];
  entities: ReturnType<typeof useDramaAssets>["entities"];
  episodeId: string | null;
  onEpisode: (id: string | null) => void;
  entityId: string | null;
  onEntity: (id: string | null) => void;
  shotId: string | null;
  onShot: (id: string | null) => void;
  onAskAgent: (prompt: string) => void;
  onOpenModule?: (id: StudioModuleId) => void;
  refreshToken: number;
};

type DramaStudioProps = {
  project: DramaProject;
  initialStage?: string;
  onOpenCanvas: () => void;
};

export function DramaStudio({
  project,
  initialStage,
  onOpenCanvas,
}: DramaStudioProps) {
  const documents = useDramaDocuments(project.id);
  const production = useDramaProduction(project.id);
  const library = useDramaAssets(project.id);
  const [moduleId, setModuleId] = useState<StudioModuleId>("document");
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const [entityId, setEntityId] = useState<string | null>(null);
  const [shotId, setShotId] = useState<string | null>(null);
  const [agentPrompt, setAgentPrompt] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!initialStage) return;
    if (initialStage === "assets") setModuleId("assets");
    else if (initialStage === "keyframes" || initialStage === "breakdown")
      setModuleId("storyboard");
    else if (initialStage === "clips" || initialStage === "timeline")
      setModuleId("edit");
    else setModuleId("script");
  }, [initialStage]);

  useEffect(() => {
    if (!version) return;
    void documents.refresh();
    void production.refresh();
    void library.refresh();
    // The token is emitted once after a mutating Agent tool completes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const document = useMemo(
    () =>
      buildDramaDocument({
        project,
        documents: documents.documents,
        entities: library.entities,
        episodes: production.episodes,
        audit: production.audit,
      }),
    [
      project,
      documents.documents,
      library.entities,
      production.episodes,
      production.audit,
    ],
  );

  const shared: StudioViewProps = {
    project,
    document,
    episodes: production.episodes,
    entities: library.entities,
    episodeId,
    onEpisode: setEpisodeId,
    entityId,
    onEntity: setEntityId,
    shotId,
    onShot: setShotId,
    onAskAgent: setAgentPrompt,
    onOpenModule: setModuleId,
    refreshToken: version,
  };

  return (
    <div className="drs">
      <nav className="drs-rail" aria-label="短剧内容">
        {modules.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={item.id === moduleId ? "active" : ""}
              onClick={() => setModuleId(item.id)}
            >
              <Icon size={18} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <section className="drs-main">
        {moduleId === "document" ? (
          <DocumentView {...shared} />
        ) : moduleId === "script" ? (
          <ScriptView {...shared} />
        ) : moduleId === "assets" ? (
          <AssetsView {...shared} />
        ) : moduleId === "storyboard" ? (
          <StoryboardView {...shared} />
        ) : moduleId === "edit" ? (
          <EditView {...shared} />
        ) : (
          <FinalView {...shared} onOpenEdit={() => setModuleId("edit")} />
        )}
      </section>

      <StudioAgent
        project={project}
        prompt={agentPrompt}
        onPromptConsumed={() => setAgentPrompt("")}
        onWorkspaceChanged={() => setVersion((value) => value + 1)}
        onOpenCanvas={onOpenCanvas}
      />
    </div>
  );
}

function StudioAgent({
  project,
  prompt,
  onPromptConsumed,
  onWorkspaceChanged,
}: {
  project: DramaProject;
  prompt: string;
  onPromptConsumed: () => void;
  onWorkspaceChanged: () => void;
  onOpenCanvas: () => void;
}) {
  const { connected } = useHealthStatus();
  const models = useModelSettings();
  const chat = useChatSession({
    selectedModel: models.selectedModel,
    onConversationsChanged: async () => undefined,
    storageKey: `mivo-drama-studio:${project.id}`,
    initialPromptFromUrl: false,
    newConversationContext: { projectId: project.id, scope: "global" },
  });
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const canSend = models.canUseSelectedModel(connected);

  const context = [
    "【短剧工作台上下文】",
    `项目：${project.title}`,
    `项目 ID：${project.id}`,
    "你是执行方：读取真实状态，直接完成剧本、资产、分镜、视频和合成，把结果交给我确认。",
    "只在重大不可逆分歧、内容边界、版权和成本上停下来问我。",
  ].join("\n");

  useEffect(() => {
    if (!prompt.trim()) return;
    chat.setInput(prompt);
    onPromptConsumed();
    // A prompt is injected once per explicit studio action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.messages]);

  useDramaToolUpdates(chat.messages, onWorkspaceChanged);

  const suggestions = [
    {
      title: "梳理当前进度",
      description: "总结已完成内容与下一步重点",
      prompt: "请梳理当前项目已完成的内容、仍未解决的问题，以及最有价值的下一步。",
    },
    {
      title: "检查内容一致性",
      description: "核对剧本、分镜和制作资产",
      prompt: "请检查剧本、分镜和制作资产的一致性，列出冲突并给出修正建议。",
    },
  ];

  return (
    <aside className="drs-agent" aria-label="Agent 对话">
      <header className="drs-agent-head">
        <strong>Agent</strong>
        <div>
          <span className="drs-chip">
            {chat.isSending ? "执行中" : connected ? "已连接" : "未连接"}
          </span>
          <button
            type="button"
            className="drs-btn is-small"
            aria-label="新对话"
            disabled={chat.isSending}
            onClick={chat.newConversation}
          >
            <MessageSquarePlus size={14} />
          </button>
        </div>
      </header>

      <div className="drs-agent-body">
        {chat.messages.length ? (
          <MivoMessages
            messages={chat.messages}
            cursor={chat.cursor}
            bottomRef={bottomRef}
            onLoadOlder={() =>
              chat.conversationId
                ? void chat.selectConversation(chat.conversationId, true)
                : undefined
            }
            onToggleReasoning={chat.toggleReasoning}
          />
        ) : (
          <div className="drs-agent-empty">
            <Sparkles size={22} />
            <strong>把下一步交给 Agent</strong>
            <p>它会读取当前项目状态，直接完成草稿、生成和自审，再把结果交给你确认。</p>
            <div className="drs-agent-suggestions">
              {suggestions.map((item) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => chat.setInput(item.prompt)}
                >
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="drs-agent-compose">
        {chat.notice && <p className="drs-notice">{chat.notice}</p>}
        <MivoChatComposer
          input={chat.input}
          models={models.models}
          selectedModelId={models.selectedModelId}
          sending={chat.isSending}
          canSend={canSend}
          onChange={chat.setInput}
          onModelChange={(id) => void models.selectModel(id)}
          onSend={(attachments) =>
            void chat.sendMessage(chat.input, context, attachments)
          }
          onStop={() => void chat.stopReply()}
        />
      </div>
    </aside>
  );
}
