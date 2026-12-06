"use client";

import {
  ArrowRight,
  Bot,
  History,
  Image as ImageIcon,
  Menu,
  MessageSquareText,
  Plus,
  Sparkles,
  Video,
  WandSparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useChatSession } from "../_features/chat/useChatSession";
import { useConversationList } from "../_features/chat/useConversationList";
import { useModelSettings } from "../_features/models/useModelSettings";
import { useHealthStatus } from "../_features/health/useHealthStatus";
import { MivoChatComposer } from "./mivoChatComposer";
import { MivoMessages } from "./mivoMessages";

const quickPrompts = [
  { icon: Sparkles, title: "梳理创意", detail: "把模糊想法整理成可执行方向", prompt: "帮我把这个想法整理成清晰、可执行的创作方案：\n" },
  { icon: ImageIcon, title: "视觉概念", detail: "建立画面、风格和参考资产", prompt: "请为这个创意设计视觉方向、画面语言和关键参考：\n" },
  { icon: Video, title: "镜头叙事", detail: "从故事推进到分镜与镜头", prompt: "请把这个故事拆成有节奏的分镜和镜头方案：\n" },
  { icon: WandSparkles, title: "继续扩展", detail: "从当前方向继续推导下一步", prompt: "请基于当前上下文继续推进，先说明下一步和需要的工具：\n" },
];

export function MivoAgentWorkspace() {
  const { connected } = useHealthStatus();
  const modelSettings = useModelSettings();
  const { conversations, refresh: refreshConversations } = useConversationList();
  const chat = useChatSession({
    selectedModel: modelSettings.selectedModel,
    onConversationsChanged: refreshConversations,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const hasMessages = chat.messages.length > 0;
  const canSend = modelSettings.canUseSelectedModel(connected);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [chat.messages]);

  function newConversation() {
    chat.newConversation();
    setHistoryOpen(false);
  }

  function chooseConversation(id: string) {
    setHistoryOpen(false);
    void chat.selectConversation(id);
  }

  return (
    <div className={`mv-agent ${hasMessages ? "has-messages" : ""}`}>
      {historyOpen && <button className="mv-backdrop" type="button" aria-label="关闭对话记录" onClick={() => setHistoryOpen(false)} />}
      <aside className={`mv-conversation-rail ${historyOpen ? "open" : ""}`}>
        <header>
          <span><MessageSquareText size={16} /> 对话记录</span>
          <button type="button" aria-label="关闭记录" onClick={() => setHistoryOpen(false)}><X size={16} /></button>
        </header>
        <button className="mv-new-conversation" type="button" onClick={newConversation}><Plus size={16} /> 新建对话</button>
        <span className="mv-rail-caption">最近对话 <small>{conversations.length}</small></span>
        <div className="mv-conversation-list">
          {conversations.map((conversation) => (
            <button
              type="button"
              key={conversation.threadId ?? conversation.id}
              className={conversation.id === chat.conversationId ? "active" : ""}
              disabled={chat.isSending}
              onClick={() => chooseConversation(conversation.id)}
            >
              <MessageSquareText size={15} />
              <span>
                <strong>{conversation.title}</strong>
                <small>{conversation.messageCount ?? 0} 条消息{conversation.status === "running" ? " · 执行中" : ""}</small>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="mv-agent-main">
        <header className="mv-agent-toolbar">
          <button type="button" className="mv-mobile-history" onClick={() => setHistoryOpen(true)} aria-label="打开历史对话"><Menu size={18} /></button>
          <div>
            <span className={connected ? "online" : ""}><i /> {connected ? "Agent 已连接" : "等待本地 Agent"}</span>
            <Link href="/models">{modelSettings.selectedModel?.name ?? "模型设置"}</Link>
          </div>
          <button type="button" onClick={() => setHistoryOpen(true)}><History size={15} /> 历史会话</button>
        </header>

        {!hasMessages ? (
          <div className="mv-agent-welcome">
            <div className="mv-welcome-heading">
              <span>AGENT WORKSPACE</span>
              <h1>今天想做什么？<em>交给 Agent 一起推进。</em></h1>
              <p>描述目标、画面或故事。Agent 会沿着当前对话读取上下文、拆解任务，并把结果同步到素材与任务。</p>
            </div>
            <MivoChatComposer
              input={chat.input}
              models={modelSettings.models}
              selectedModelId={modelSettings.selectedModelId}
              connected={connected}
              sending={chat.isSending}
              canSend={canSend}
              onChange={chat.setInput}
              onModelChange={(id) => void modelSettings.selectModel(id)}
              onSend={() => void chat.sendMessage(chat.input)}
              onStop={() => void chat.stopReply()}
            />
            {chat.notice && <p className="mv-alert">{chat.notice}</p>}
            <div className="mv-quick-prompts">
              {quickPrompts.map(({ icon: Icon, title, detail, prompt }) => (
                <button key={title} type="button" onClick={() => chat.setInput(prompt)}>
                  <span><Icon size={18} /></span>
                  <div><strong>{title}</strong><small>{detail}</small></div>
                  <ArrowRight size={14} />
                </button>
              ))}
            </div>
            <div className="mv-agent-principles">
              <span><Bot size={15} /> 理解意图</span>
              <i />
              <span>拆解任务</span>
              <i />
              <span>调用工具</span>
              <i />
              <span>沉淀结果</span>
            </div>
          </div>
        ) : (
          <div className="mv-chat-stage">
            <header className="mv-chat-title">
              <div><Bot size={17} /><strong>创意协作</strong><small>{conversations.find((item) => item.id === chat.conversationId)?.title ?? "当前对话"}</small></div>
              <button type="button" onClick={newConversation}><Plus size={15} /> 新对话</button>
            </header>
            <div className="mv-chat-scroll">
              <MivoMessages
                messages={chat.messages}
                cursor={chat.cursor}
                bottomRef={bottomRef}
                onLoadOlder={() => chat.conversationId && void chat.selectConversation(chat.conversationId, true)}
                onToggleReasoning={chat.toggleReasoning}
              />
            </div>
            <div className="mv-chat-compose-dock">
              {chat.notice && <p className="mv-alert">{chat.notice}</p>}
              <MivoChatComposer
                input={chat.input}
                models={modelSettings.models}
                selectedModelId={modelSettings.selectedModelId}
                connected={connected}
                sending={chat.isSending}
                canSend={canSend}
                onChange={chat.setInput}
                onModelChange={(id) => void modelSettings.selectModel(id)}
                onSend={() => void chat.sendMessage(chat.input)}
                onStop={() => void chat.stopReply()}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
