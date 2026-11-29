"use client";

import { Menu } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ChatMessage } from "../../_features/chat/types";
import { Composer } from "../conversation/Composer";
import { MessageList } from "../conversation/MessageList";

type ChatViewProps = {
  messages: ChatMessage[];
  cursor: string | null;
  notice: string;
  input: string;
  selectedModelName: string;
  isSending: boolean;
  canSend: boolean;
  onChangeInput: (value: string) => void;
  onLoadOlder: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onSend: () => void;
  onStop: () => void;
  onToggleReasoning: (messageId: string) => void;
};

export function ChatView({
  messages,
  cursor,
  notice,
  input,
  selectedModelName,
  isSending,
  canSend,
  onChangeInput,
  onLoadOlder,
  onOpenHistory,
  onOpenSettings,
  onSend,
  onStop,
  onToggleReasoning,
}: ChatViewProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  return (
    <section className="chat-panel">
      <button
        className="mobile-history-trigger"
        type="button"
        title="打开对话记录"
        aria-label="打开对话记录"
        onClick={onOpenHistory}
      >
        <Menu size={18} />
      </button>
      <div className="conversation-area">
        <MessageList
          messages={messages}
          cursor={cursor}
          bottomRef={bottomRef}
          onLoadOlder={onLoadOlder}
          onToggleReasoning={onToggleReasoning}
        />
      </div>
      <div className="composer-dock">
        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}
        <Composer
          compact
          input={input}
          selectedModelName={selectedModelName}
          isSending={isSending}
          canSend={canSend}
          onChangeInput={onChangeInput}
          onOpenSettings={onOpenSettings}
          onSend={onSend}
          onStop={onStop}
        />
      </div>
    </section>
  );
}
