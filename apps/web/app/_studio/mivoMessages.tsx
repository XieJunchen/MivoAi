"use client";

import {
  ChevronDown,
  ChevronRight,
  FileText,
  Film,
  LoaderCircle,
  Music2,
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
        const toolCalls = message.toolCalls ?? [];
        const showTyping = message.role === "assistant" && message.status === "streaming" && !message.content && !message.reasoning && !toolCalls.length;
        return (
          <article key={message.id} className={`mv-message ${message.role}`} aria-label={message.role === "assistant" ? "MivoAi Agent 回复" : "你的消息"}>
            <div className="mv-message-body">
              {(message.status === "interrupted" || message.status === "error") && <header>
                {message.status === "interrupted" && <small className="warn"><TriangleAlert size={12} /> 已中断</small>}
                {message.status === "error" && <small className="error"><TriangleAlert size={12} /> 连接异常</small>}
              </header>}

              {message.reasoning && (
                <div className="mv-reasoning">
                  <button type="button" aria-expanded={Boolean(message.reasoningOpen)} onClick={() => onToggleReasoning(message.id)}>
                    {message.reasoningOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    思考过程
                  </button>
                  {message.reasoningOpen && <pre>{message.reasoning}</pre>}
                </div>
              )}

              {toolCalls.length ? (
                <div className="mv-tools">
                  {toolCalls.map((call) => (
                    <details key={call.id} className={`mv-tool ${call.status}`}>
                      <summary>
                        {call.status === "running" ? <LoaderCircle className="mv-spin" size={14} /> : call.status === "failed" ? <TriangleAlert size={14} /> : <Wrench size={14} />}
                        <span title={call.name}>{toolName(call.name)}</span>
                        <ChevronRight className="mv-disclosure-arrow" size={13} />
                        <small>{call.status === "running" ? "执行中" : call.status === "failed" ? "失败" : call.durationMs != null ? `${(call.durationMs / 1000).toFixed(1)}s` : "完成"}</small>
                      </summary>
                      {call.arguments && <pre>{JSON.stringify(call.arguments, null, 2)}</pre>}
                      {call.result && <pre>{call.result.slice(0, 1600)}</pre>}
                    </details>
                  ))}
                </div>
              ) : null}

              {message.attachments?.length ? (
                <div className="mv-message-attachments">
                  {message.attachments.map((attachment) => (
                    <a
                      key={attachment.id}
                      className={`mv-message-attachment is-${attachment.kind}`}
                      href={backendResourceUrl(attachment.url)}
                      target="_blank"
                      rel="noreferrer"
                      title={attachment.name}
                    >
                      {attachment.kind === "image" ? (
                        <img src={backendResourceUrl(attachment.url)} alt="" loading="lazy" />
                      ) : attachment.kind === "video" ? (
                        <Film size={18} />
                      ) : attachment.kind === "audio" ? (
                        <Music2 size={18} />
                      ) : (
                        <FileText size={18} />
                      )}
                      <span>{attachment.name}</span>
                    </a>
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

const toolActions: Record<string, string> = {
  audit: "检查",
  bind: "绑定",
  cancel: "取消",
  create: "创建",
  discover: "查找",
  generate: "生成",
  get: "读取",
  list: "列出",
  plan: "规划",
  process: "处理",
  render: "渲染",
  retry: "重试",
  review: "审核",
  save: "保存",
  set: "设置",
  start: "启动",
  synthesize: "合成",
  update: "更新",
};

const toolObjects: Record<string, string> = {
  drama_asset_candidate: "短剧资产候选",
  drama_asset_candidates: "短剧资产候选",
  drama_canvas: "短剧画布",
  drama_control_room: "短剧制作台",
  drama_episode: "短剧单集",
  drama_episodes: "短剧分集",
  drama_entity_prompt: "角色提示词",
  drama_export_manifests: "短剧导出清单",
  drama_production: "短剧制作数据",
  drama_production_run: "短剧制作任务",
  drama_production_runs: "短剧制作任务",
  drama_project: "短剧项目",
  drama_projects: "短剧项目",
  drama_roles: "短剧角色",
  drama_script: "短剧剧本",
  drama_series: "短剧设定",
  drama_shot_direction: "分镜运镜",
  drama_shot_history: "分镜历史",
  drama_shot_prompt: "分镜提示词",
  drama_shot_status: "分镜状态",
  drama_shots: "短剧分镜",
  drama_stage: "短剧阶段",
  media_assets: "素材",
  media_models: "媒体模型",
  media_task: "生成任务",
  media_tasks: "生成任务",
  shared_context: "共享上下文",
  speech_voices: "音色",
};

function toolName(name: string) {
  const known: Record<string, string> = {
    apply_patch: "修改文件",
    read_file: "读取文件",
    read_workspace: "读取工作区",
    search: "搜索内容",
    shell: "运行命令",
    view_image: "查看图片",
    web: "访问网页",
  };
  if (known[name]) return known[name];

  const parts = name.replace(/^zaojing_/, "").split("_");
  const action = toolActions[parts[0]];
  const object = toolObjects[parts.slice(1).join("_")];
  return action && object ? `${action}${object}` : name;
}
