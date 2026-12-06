"use client";

import { ArrowUp, Bot, ChevronDown, CircleStop, Sparkles, WandSparkles } from "lucide-react";
import type { FormEvent, KeyboardEvent } from "react";
import Link from "next/link";
import type { Model } from "../_features/models/types";

type Props = {
  input: string;
  models: Model[];
  selectedModelId: string;
  connected: boolean;
  sending: boolean;
  canSend: boolean;
  onChange: (value: string) => void;
  onModelChange: (modelId: string) => void;
  onSend: () => void;
  onStop: () => void;
};

export function MivoChatComposer({
  input,
  models,
  selectedModelId,
  connected,
  sending,
  canSend,
  onChange,
  onModelChange,
  onSend,
  onStop,
}: Props) {
  const textModels = models.filter((model) => model.capabilities.includes("text"));
  const selected = textModels.find((model) => model.id === selectedModelId) ?? textModels[0];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (input.trim() && canSend && !sending) onSend();
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (input.trim() && canSend && !sending) onSend();
    }
  }

  return (
    <form className="mv-composer" onSubmit={submit}>
      <textarea
        aria-label="发送消息"
        value={input}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
        placeholder="描述你想做的内容，或把问题交给 Agent…"
        rows={4}
      />
      <div className="mv-composer-footer">
        <div className="mv-composer-tools">
          <label className="mv-model-select">
            <Bot size={16} />
            <select
              aria-label="选择文本模型"
              value={selected?.id ?? ""}
              onChange={(event) => onModelChange(event.target.value)}
            >
              {textModels.length ? textModels.map((model) => (
                <option value={model.id} key={model.id}>{model.name}</option>
              )) : <option value="">等待模型目录</option>}
            </select>
            <ChevronDown size={13} />
          </label>
          <button type="button" className="mv-prompt-preset" onClick={() => onChange("请先读取当前项目上下文，再用可执行步骤帮我推进。")}>
            <WandSparkles size={14} /> 创意策划
          </button>
          <Link href="/models">模型设置</Link>
        </div>
        <div className="mv-composer-submit">
          <span className={connected ? "online" : ""}><Sparkles size={13} /> {connected ? "本地 Codex" : "等待连接"}</span>
          {sending ? (
            <button type="button" className="stop" onClick={onStop} aria-label="停止回复"><CircleStop size={18} /></button>
          ) : (
            <button type="submit" disabled={!input.trim() || !canSend} aria-label="发送消息"><ArrowUp size={18} /></button>
          )}
        </div>
      </div>
    </form>
  );
}
