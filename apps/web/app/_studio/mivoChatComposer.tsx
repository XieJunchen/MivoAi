"use client";

import { ArrowUp, CircleStop, SlidersHorizontal } from "lucide-react";
import { useLayoutEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import type { Model } from "../_features/models/types";
import { MivoSelect } from "../_components/ui/MivoSelect";

type Props = {
  input: string;
  models: Model[];
  selectedModelId: string;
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
  sending,
  canSend,
  onChange,
  onModelChange,
  onSend,
  onStop,
}: Props) {
  const textModels = models.filter((model) => model.capabilities.includes("text"));
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [input]);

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
        ref={textareaRef}
        aria-label="发送消息"
        value={input}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
        placeholder="给 Agent 一个任务…"
        rows={2}
      />
      <div className="mv-composer-footer">
        <div className="mv-composer-tools">
          <MivoSelect
            className="mv-model-select"
            ariaLabel="选择文本模型"
            value={textModels.some((model) => model.id === selectedModelId) ? selectedModelId : textModels[0]?.id ?? ""}
            options={textModels.map((model) => ({ value: model.id, label: model.name }))}
            placeholder="等待模型目录"
            onChange={onModelChange}
          />
          <Link href="/models" aria-label="模型设置"><SlidersHorizontal size={14} /> 模型</Link>
        </div>
        <div className="mv-composer-submit">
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
