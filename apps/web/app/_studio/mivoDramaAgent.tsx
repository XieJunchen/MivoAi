"use client";

import {
  ArrowUp,
  Bot,
  CircleStop,
  PanelRightClose,
  Plus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { useChatSession } from "../_features/chat/useChatSession";
import { useDramaToolUpdates } from "../_features/drama/useDramaToolUpdates";
import type { DramaStage } from "../_features/drama/productionStages";
import type { DramaProject } from "../_features/drama/types";
import { useHealthStatus } from "../_features/health/useHealthStatus";
import { useModelSettings } from "../_features/models/useModelSettings";
import { MivoMessages } from "./mivoMessages";

export type AgentReference = {
  title: string;
  description: string;
  stage?: DramaStage;
};

const refreshConversations = async () => {};
const starterPrompts = [
  "梳理项目进度",
  "起草下一步制作计划",
  "检查剧本与分镜的一致性",
];

export function MivoDramaAgent({
  project,
  reference,
  clearReference,
  onWorkspaceChanged,
  onClose,
  unsaved,
}: {
  project: DramaProject;
  reference: AgentReference | null;
  clearReference: () => void;
  onWorkspaceChanged: () => void;
  onClose: () => void;
  unsaved: boolean;
}) {
  const { connected } = useHealthStatus();
  const models = useModelSettings();
  const chat = useChatSession({
    selectedModel: models.selectedModel,
    onConversationsChanged: refreshConversations,
    storageKey: `mivo-drama-agent:${project.id}:workspace`,
    initialPromptFromUrl: false,
    newConversationContext: { projectId: project.id, scope: "global" },
  });
  const bottomRef = useRef<HTMLDivElement>(null);
  const canSend = models.canUseSelectedModel(connected);
  useDramaToolUpdates(chat.messages, onWorkspaceChanged);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [chat.messages.length, chat.isSending]);

  function send() {
    const text = chat.input.trim();
    if (!text || !canSend || chat.isSending) return;
    const context = [
      "【短剧工作台上下文】",
      `项目：${project.title}（${project.id}）`,
      "你可以直接读取和编辑本项目画布中的全部节点、提示词与参数、连线和视口。修改前先读取最新画布，更新时保留未修改节点并提交最新 revision。",
      reference ? `引用节点：${reference.title}` : "",
      reference?.stage
        ? `阶段：${reference.stage.id}。交付物：${reference.stage.deliverable}`
        : "",
      reference?.description
        ? `引用内容：${reference.description.slice(0, 2000)}`
        : "",
      "通过短剧工具读取和修改真实项目状态。昂贵生成和阶段审批需要用户明确确认。",
    ]
      .filter(Boolean)
      .join("\n");
    chat.setInput("");
    void chat.sendMessage(text, context);
  }

  return (
    <aside className="drama-editor-agent" aria-label="短剧 Agent 对话">
      <header>
        <div>
          <Bot size={17} />
          <strong>Agent</strong>
          <span className={connected ? "connected" : ""}>
            {connected ? "在线" : "离线"}
          </span>
        </div>
        <div>
          <button
            type="button"
            aria-label="新建 Agent 对话"
            title="新建对话"
            disabled={chat.isSending}
            onClick={chat.newConversation}
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            aria-label="收起 Agent"
            title="收起 Agent"
            onClick={onClose}
          >
            <PanelRightClose size={16} />
          </button>
        </div>
      </header>
      <div className="drama-editor-messages">
        {chat.messages.length ? (
          <MivoMessages
            messages={chat.messages}
            cursor={chat.cursor}
            bottomRef={bottomRef}
            onLoadOlder={() => {
              if (chat.conversationId)
                void chat.selectConversation(chat.conversationId, true);
            }}
            onToggleReasoning={chat.toggleReasoning}
          />
        ) : (
          <div className="drama-agent-welcome">
            <Bot size={26} strokeWidth={1.4} />
            <h2>从哪里开始？</h2>
            <p>可以引用节点，也可以让 Agent 读取和编辑整张画布。</p>
            {starterPrompts.map((prompt) => (
              <button
                type="button"
                key={prompt}
                onClick={() => chat.setInput(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}
      </div>
      <form
        className="drama-agent-input"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {reference && (
          <button
            type="button"
            className="drama-agent-reference"
            title="移除节点引用"
            onClick={clearReference}
          >
            {reference.title}
            <X size={13} />
          </button>
        )}
        {chat.notice && <p role="status">{chat.notice}</p>}
        <textarea
          aria-label="短剧 Agent 指令"
          placeholder="输入制作指令…"
          value={chat.input}
          onChange={(event) => chat.setInput(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              send();
            }
          }}
        />
        <footer>
          <Link
            href="/models"
            title="模型与工作流"
            aria-disabled={unsaved}
            onNavigate={(event) => {
              if (unsaved) event.preventDefault();
            }}
          >
            {models.selectedModel?.name ?? "本地 Codex"}
          </Link>
          {chat.isSending ? (
            <button
              type="button"
              className="drama-agent-send"
              onClick={() => void chat.stopReply()}
              aria-label="停止回复"
            >
              <CircleStop size={16} />
            </button>
          ) : (
            <button
              type="submit"
              className="drama-agent-send"
              disabled={!chat.input.trim() || !canSend}
              aria-label="发送指令"
              title={canSend ? "发送" : "当前模型不可用"}
            >
              <ArrowUp size={17} />
            </button>
          )}
        </footer>
      </form>
    </aside>
  );
}
