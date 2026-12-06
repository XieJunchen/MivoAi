"use client";

import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Sparkles,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import type { RefObject } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { backendResourceUrl } from "../../shared/ui/backend-resource";
import { messageContentForMarkdown, messageMedia } from "../_features/chat/media";
import type { ChatMessage } from "../_features/chat/types";

type Props = {
  messages: ChatMessage[];
  cursor: string | null;
  bottomRef: RefObject<HTMLDivElement | null>;
  onLoadOlder: () => void;
  onToggleReasoning: (messageId: string) => void;
};

export function MivoMessages({ messages, cursor, bottomRef, onLoadOlder, onToggleReasoning }: Props) {
  return (
    <div className="mv-message-list">
      {cursor && <button className="mv-load-older" type="button" onClick={onLoadOlder}>加载更早消息</button>}
      {messages.map((message) => {
        const media = messageMedia(message);
        const showTyping = message.role === "assistant" && message.status === "streaming" && !message.content;
        return (
          <article key={message.id} className={`mv-message ${message.role}`}>
            {message.role === "assistant" && <span className="mv-message-avatar"><Sparkles size={15} /></span>}
            <div className="mv-message-body">
              <header>
                <strong>{message.role === "assistant" ? "MivoAi Agent" : "你"}</strong>
                {message.status === "done" && <small><CheckCircle2 size={12} /> 已完成</small>}
                {message.status === "interrupted" && <small className="warn"><TriangleAlert size={12} /> 已中断</small>}
                {message.status === "error" && <small className="error"><TriangleAlert size={12} /> 连接异常</small>}
              </header>

              {message.reasoning && (
                <div className="mv-reasoning">
                  <button type="button" onClick={() => onToggleReasoning(message.id)}>
                    {message.reasoningOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    思考过程
                    {message.reasoningTokens ? <span>{message.reasoningTokens} tokens</span> : null}
                  </button>
                  {message.reasoningOpen && <pre>{message.reasoning}</pre>}
                </div>
              )}

              {message.toolCalls?.length ? (
                <div className="mv-tools">
                  {message.toolCalls.map((call) => (
                    <details key={call.id} className={`mv-tool ${call.status}`}>
                      <summary>
                        {call.status === "running" ? <LoaderCircle className="mv-spin" size={13} /> : call.status === "failed" ? <TriangleAlert size={13} /> : <CheckCircle2 size={13} />}
                        <Wrench size={13} />
                        <span>{call.name}</span>
                        <small>{call.status === "running" ? "执行中" : call.status === "failed" ? "失败" : call.durationMs ? `${(call.durationMs / 1000).toFixed(1)}s` : "完成"}</small>
                      </summary>
                      {call.arguments && <pre>{JSON.stringify(call.arguments, null, 2)}</pre>}
                      {call.result && <pre>{call.result.slice(0, 1600)}</pre>}
                    </details>
                  ))}
                </div>
              ) : null}

              {media.length ? (
                <div className="mv-message-media">
                  {media.map((item, index) => (
                    <div key={`${item.url}-${index}`} className="mv-message-media-item">
                      {item.kind === "video" ? (
                        <video src={backendResourceUrl(item.url)} controls playsInline preload="metadata" />
                      ) : item.kind === "audio" ? (
                        <audio src={backendResourceUrl(item.url)} controls preload="metadata" />
                      ) : item.kind === "image" ? (
                        <a href={backendResourceUrl(item.url)} target="_blank" rel="noreferrer">
                          <img src={backendResourceUrl(item.url)} alt="Agent 生成图片" loading="lazy" />
                        </a>
                      ) : (
                        <a href={backendResourceUrl(item.url)} target="_blank" rel="noreferrer">打开生成文件</a>
                      )}
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="mv-markdown">
                <Markdown
                  remarkPlugins={[remarkGfm]}
                  skipHtml
                  components={{
                    img: ({ src, alt }) => typeof src === "string" ? (
                      <a href={backendResourceUrl(src)} target="_blank" rel="noreferrer">
                        <img src={backendResourceUrl(src)} alt={alt ?? "Agent 生成图片"} loading="lazy" />
                      </a>
                    ) : null,
                  }}
                >
                  {messageContentForMarkdown(message.content) || (showTyping ? "正在组织下一步…" : "")}
                </Markdown>
              </div>
              {showTyping && <span className="mv-typing"><i /><i /><i /></span>}
            </div>
          </article>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
