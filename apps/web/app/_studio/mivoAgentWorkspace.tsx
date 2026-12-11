"use client";

import "../mivoDesign.css";

import { Menu, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useChatSession } from "../_features/chat/useChatSession";
import { useConversationList } from "../_features/chat/useConversationList";
import { useModelSettings } from "../_features/models/useModelSettings";
import { useHealthStatus } from "../_features/health/useHealthStatus";
import { MivoChatComposer } from "./mivoChatComposer";
import { MivoMessages } from "./mivoMessages";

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
  const currentTitle = conversations.find((item) => item.id === chat.conversationId)?.title;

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
          <strong>对话记录</strong>
          <button className="mv-rail-close" type="button" aria-label="关闭记录" onClick={() => setHistoryOpen(false)}><X size={16} /></button>
        </header>
        <button className="mv-new-conversation" type="button" onClick={newConversation}><Plus size={16} /> 新建对话</button>
        <span className="mv-rail-caption">最近对话 <small>{conversations.length}</small></span>
        <div className="mv-conversation-list">
          {conversations.length ? conversations.map((conversation) => (
            <button
              type="button"
              key={conversation.threadId ?? conversation.id}
              className={conversation.id === chat.conversationId ? "active" : ""}
              disabled={chat.isSending}
              onClick={() => chooseConversation(conversation.id)}
            >
              <span>
                <strong>{conversation.title}</strong>
                <small>{conversation.messageCount ?? 0} 条消息{conversation.status === "running" ? " · 执行中" : ""}</small>
              </span>
            </button>
          )) : <p className="mv-conversation-empty">暂无对话</p>}
        </div>
      </aside>

      <section className="mv-agent-main">
        <header className="mv-agent-toolbar">
          <button type="button" className="mv-mobile-history" onClick={() => setHistoryOpen(true)} aria-label="打开历史对话"><Menu size={18} /></button>
          <strong className="mv-current-conversation">{hasMessages ? currentTitle ?? "当前对话" : "新对话"}</strong>
          <div className="mv-agent-connection">
            <span className={connected ? "online" : ""}><i /> {connected ? "Agent 已连接" : "等待本地 Agent"}</span>
          </div>
          {hasMessages && <button type="button" onClick={newConversation} aria-label="新建对话"><Plus size={16} /><span>新对话</span></button>}
        </header>

        {!hasMessages ? (
          <div className="mv-agent-welcome">
            <div className="mv-agent-start">
              <MivoChatComposer
                input={chat.input}
                models={modelSettings.models}
                selectedModelId={modelSettings.selectedModelId}
                sending={chat.isSending}
                canSend={canSend}
                onChange={chat.setInput}
                onModelChange={(id) => void modelSettings.selectModel(id)}
                onSend={(attachments) => void chat.sendMessage(chat.input, "", attachments)}
                onStop={() => void chat.stopReply()}
              />
              {chat.notice && <p className="mv-alert">{chat.notice}</p>}
            </div>
          </div>
        ) : (
          <div className="mv-chat-stage">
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
                sending={chat.isSending}
                canSend={canSend}
                onChange={chat.setInput}
                onModelChange={(id) => void modelSettings.selectModel(id)}
                onSend={(attachments) => void chat.sendMessage(chat.input, "", attachments)}
                onStop={() => void chat.stopReply()}
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
