"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  createConversation,
  interruptConversation,
  loadConversation,
  streamMessage,
} from "./api";
import { applyServerEvent } from "./streamReducer";
import type { ChatAttachment, ChatMessage } from "./types";
import type { Model } from "../models/types";

type ChatSessionOptions = {
  selectedModel: Model | undefined;
  onConversationsChanged: () => Promise<void>;
  storageKey?: string;
  initialPromptFromUrl?: boolean;
  newConversationContext?: {
    projectId?: string | null;
    episodeId?: string | null;
    scope?: string | null;
  };
};

export function useChatSession({
  selectedModel,
  onConversationsChanged,
  storageKey = "zaojing-conversation",
  initialPromptFromUrl = true,
  newConversationContext,
}: ChatSessionOptions) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const viewVersion = useRef(0);
  const refreshRecoveredConversations = useEffectEvent(onConversationsChanged);

  function patchAssistant(
    assistantId: string,
    updater: (message: ChatMessage) => ChatMessage,
  ) {
    setMessages((current) =>
      current.map((item) => (item.id === assistantId ? updater(item) : item)),
    );
  }

  async function selectConversation(id: string, older = false) {
    if (!older) {
      viewVersion.current++;
      abortRef.current?.abort();
      abortRef.current = null;
      setConversationId(id);
      setIsSending(true);
      setRecoveringId(null);
    }
    const version = viewVersion.current;
    try {
      const data = await loadConversation(id, older ? cursor : null);
      if (version !== viewVersion.current) return;
      setConversationId(id);
      localStorage.setItem(storageKey, id);
      setMessages((current) =>
        older
          ? [...data.messages.map(stripDramaContext), ...current]
          : data.messages.map(stripDramaContext),
      );
      setCursor(data.cursor);
      if (!abortRef.current) setRecoveringId(data.active ? id : null);
      setNotice("");
    } catch (error) {
      if (version === viewVersion.current) setNotice((error as Error).message);
    } finally {
      if (!older && version === viewVersion.current) setIsSending(false);
    }
  }

  useEffect(() => {
    if (!recoveringId) return;
    const id = recoveringId;
    const version = viewVersion.current;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function synchronizeReply() {
      try {
        const data = await loadConversation(id, null, controller.signal);
        if (controller.signal.aborted || version !== viewVersion.current) return;
        setMessages((current) => {
          const previous = new Map(current.map((message) => [message.id, message]));
          return data.messages.map((message) => ({
            ...stripDramaContext(message),
            reasoningOpen: previous.get(message.id)?.reasoningOpen,
          }));
        });
        setCursor(data.cursor);
        setNotice("");
        if (!data.active) {
          setRecoveringId(null);
          void refreshRecoveredConversations();
          return;
        }
      } catch {
        if (controller.signal.aborted || version !== viewVersion.current) return;
        setNotice("连接中断，正在重新同步回复…");
      }
      timer = setTimeout(synchronizeReply, 1000);
    }

    void synchronizeReply();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [recoveringId]);

  useEffect(() => {
    function cleanup() {
      viewVersion.current++;
      abortRef.current?.abort();
      abortRef.current = null;
    }
    setMessages([]);
    setConversationId(null);
    setCursor(null);
    setNotice("");
    setInput("");
    setIsSending(false);
    setRecoveringId(null);
    if (initialPromptFromUrl) {
      const params = new URLSearchParams(window.location.search);
      const initialPrompt = params.get("prompt")?.trim();
      if (initialPrompt) {
        setInput(initialPrompt);
        window.history.replaceState({}, "", "/chat");
        return cleanup;
      }
    }
    const saved = localStorage.getItem(storageKey);
    if (saved) void selectConversation(saved);
    return cleanup;
    // The saved conversation is restored when the scoped thread key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, initialPromptFromUrl]);

  function newConversation() {
    viewVersion.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setMessages([]);
    setConversationId(null);
    localStorage.removeItem(storageKey);
    setCursor(null);
    setNotice("");
    setInput("");
    setIsSending(false);
    setRecoveringId(null);
  }

  async function sendMessage(
    text: string,
    hiddenContext = "",
    attachments: ChatAttachment[] = [],
  ) {
    const message = text.trim();
    if ((!message && !attachments.length) || isSending || recoveringId || abortRef.current) return;
    const version = viewVersion.current;
    const transportMessage = hiddenContext.trim()
      ? `${hiddenContext.trim()}\n\n用户消息：\n${message}`
      : message;

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: message,
      attachments,
    };
    const assistantId = crypto.randomUUID();
    setMessages((current) => [
      ...current,
      userMessage,
      { id: assistantId, role: "assistant", content: "", status: "streaming" },
    ]);
    setInput("");
    setNotice("");
    setIsSending(true);

    const controller = new AbortController();
    abortRef.current = controller;
    let currentAssistantId = assistantId;
    let cid = conversationId;
    let receivedMeta = false;
    let receivedError = false;
    try {
      if (!cid) {
        const created = await createConversation(newConversationContext);
        if (version !== viewVersion.current) return;
        cid = created.id;
        setConversationId(cid);
        localStorage.setItem(storageKey, cid);
      }
      await streamMessage(
        {
          conversationId: cid,
          message: transportMessage,
          clientMessageId: userMessage.id,
          providerId: selectedModel?.providerId ?? "codex_local",
          modelId: selectedModel?.id ?? "codex-local-default",
          assetIds: attachments.map((attachment) => attachment.id),
          signal: controller.signal,
        },
        (event) => {
          if (controller.signal.aborted || version !== viewVersion.current) return;
          if (event.type === "error") receivedError = true;
          if (event.type === "meta" && event.assistantMessageId) {
            receivedMeta = true;
            const previousId = currentAssistantId;
            const nextId = event.assistantMessageId;
            currentAssistantId = nextId;
            setMessages((current) =>
              current.map((item) =>
                item.id === previousId ? { ...item, id: nextId } : item,
              ),
            );
            return;
          }
          if (event.type === "done" && event.status === "interrupted") {
            setNotice("回复已停止");
          }
          patchAssistant(currentAssistantId, (item) =>
            applyServerEvent(item, event),
          );
        },
      );
    } catch (error) {
      if (version !== viewVersion.current || controller.signal.aborted) return;
      if (receivedMeta && cid && !receivedError) {
        setRecoveringId(cid);
      } else if ((error as Error).name !== "AbortError") {
        const messageText = (error as Error).message;
        setNotice(messageText);
        setMessages((current) =>
          current.map((item) =>
            item.id === currentAssistantId
              ? { ...item, status: "error", content: item.content || messageText }
              : item,
          ),
        );
      }
    } finally {
      if (abortRef.current === controller) {
        setIsSending(false);
        abortRef.current = null;
        await onConversationsChanged();
      }
    }
  }

  async function stopReply() {
    if (!conversationId) return;
    const version = viewVersion.current;
    try {
      await interruptConversation(conversationId);
    } catch (error) {
      if (version === viewVersion.current) setNotice((error as Error).message);
    }
  }

  function toggleReasoning(messageId: string) {
    setMessages((current) =>
      current.map((message) =>
        message.id === messageId
          ? { ...message, reasoningOpen: !message.reasoningOpen }
          : message,
      ),
    );
  }

  return {
    input,
    setInput,
    messages,
    conversationId,
    cursor,
    notice,
    isSending: isSending || recoveringId !== null,
    selectConversation,
    newConversation,
    sendMessage,
    stopReply,
    toggleReasoning,
  };
}

function stripDramaContext(message: ChatMessage): ChatMessage {
  if (
    message.role !== "user"
    || !message.content.startsWith("【短剧工作台上下文】")
  ) {
    return message;
  }
  const marker = "\n\n用户消息：\n";
  const index = message.content.indexOf(marker);
  return {
    ...message,
    content:
      index >= 0
        ? message.content.slice(index + marker.length)
        : message.content,
  };
}
