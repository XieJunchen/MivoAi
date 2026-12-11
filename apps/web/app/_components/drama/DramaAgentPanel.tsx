"use client";

import { MessageSquarePlus, Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";
import { useChatSession } from "../../_features/chat/useChatSession";
import { useDramaToolUpdates } from "../../_features/drama/useDramaToolUpdates";
import { useHealthStatus } from "../../_features/health/useHealthStatus";
import { useModelSettings } from "../../_features/models/useModelSettings";
import { MivoChatComposer } from "../../_studio/mivoChatComposer";
import { MivoMessages } from "../../_studio/mivoMessages";

type DramaAgentPanelProps = {
  projectId: string;
  projectTitle: string;
  episodeId: string | null;
  stageId: string;
  scope: "global" | "episode" | "stage";
  scopeLabel: string;
  stageLabel: string;
  threadKey: string;
  externalPrompt: string;
  onPromptConsumed: () => void;
  onWorkspaceChanged: () => void;
};

const suggestions = [
  {
    title: "梳理当前进度",
    description: "总结已完成内容与下一步重点",
    prompt:
      "请基于当前项目上下文，梳理已完成的内容、仍未解决的问题，以及最有价值的下一步。",
  },
  {
    title: "检查内容一致性",
    description: "核对剧本、分镜和制作资产",
    prompt:
      "请检查当前范围内剧本、分镜和制作资产的一致性，列出具体冲突，并给出可执行的修正建议。",
  },
];

export function DramaAgentPanel({
  projectId,
  projectTitle,
  episodeId,
  stageId,
  scope,
  scopeLabel,
  stageLabel,
  threadKey,
  externalPrompt,
  onPromptConsumed,
  onWorkspaceChanged,
}: DramaAgentPanelProps) {
  const { connected } = useHealthStatus();
  const modelSettings = useModelSettings();
  const chat = useChatSession({
    selectedModel: modelSettings.selectedModel,
    onConversationsChanged: async () => undefined,
    storageKey: threadKey,
    initialPromptFromUrl: false,
    newConversationContext: { projectId, episodeId, scope },
  });
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const canSend = modelSettings.canUseSelectedModel(connected);

  const scopeContext = [
    "【短剧工作台上下文】",
    `项目：${projectTitle}`,
    `项目 ID：${projectId}`,
    `当前范围：${scopeLabel}`,
    `当前阶段：${stageLabel}（${stageId}）`,
    episodeId ? `当前分集 ID：${episodeId}` : "当前范围不限定单一分集",
    episodeId
      ? "单集操作优先调用 zaojing_get_drama_episode，只读取当前分集。"
      : "",
    episodeId
      ? "修改单集计划或镜头后调用 zaojing_audit_drama_episode，修复错误后再请求用户确认。"
      : "",
    stageId === "script"
      ? "提交剧本审批前调用 zaojing_audit_drama_script，修复分集、场次、对白和占位符问题。"
      : "",
    "AI 主导原则：除首次创意方向和内容边界外，你负责编剧、表演、角色、场景、分镜和视频的专业执行；我主要做审核、否决或要求重做。只在重大不可逆分歧、内容边界、版权、成本或我明确否决时停下来集中提问。",
    "请使用造境短剧工具读取和修改真实状态；需要昂贵生成或阶段放行时先向用户确认。",
  ]
    .filter(Boolean)
    .join("\n");

  useEffect(() => {
    if (!externalPrompt.trim()) return;
    chat.setInput(externalPrompt);
    onPromptConsumed();
    // A prompt is injected once per explicit canvas action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.messages]);

  useDramaToolUpdates(chat.messages, onWorkspaceChanged);

  return (
    <aside className="drama-agent-panel" aria-label="Agent 对话">
      <header className="drama-agent-panel-head">
        <strong>Agent</strong>
        <div>
          <em className={chat.isSending ? "busy" : connected ? "ready" : ""}>
            {chat.isSending ? "执行中" : connected ? "已连接" : "未连接"}
          </em>
          <button
            type="button"
            title="新对话"
            aria-label="新对话"
            disabled={chat.isSending}
            onClick={chat.newConversation}
          >
            <MessageSquarePlus size={15} />
          </button>
        </div>
      </header>

      <div className="drama-agent-conversation">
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
          <div className="drama-agent-empty">
            <Sparkles size={22} />
            <strong>把下一步交给 Agent</strong>
            <p>它会读取当前项目状态，直接完成草稿、生成和自审，再把结果交给你确认。</p>
            <div className="drama-agent-suggestions">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion.title}
                  type="button"
                  onClick={() => chat.setInput(suggestion.prompt)}
                >
                  <strong>{suggestion.title}</strong>
                  <small>{suggestion.description}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="drama-agent-compose">
        {chat.notice && <p className="notice">{chat.notice}</p>}
        <MivoChatComposer
          input={chat.input}
          models={modelSettings.models}
          selectedModelId={modelSettings.selectedModelId}
          sending={chat.isSending}
          canSend={canSend}
          onChange={chat.setInput}
          onModelChange={(id) => void modelSettings.selectModel(id)}
          onSend={(attachments) =>
            void chat.sendMessage(chat.input, scopeContext, attachments)
          }
          onStop={() => void chat.stopReply()}
        />
      </div>
    </aside>
  );
}
