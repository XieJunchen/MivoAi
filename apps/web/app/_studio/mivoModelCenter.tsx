"use client";

import "../mivoDesign.css";

import { CheckCircle2, Cpu, FlaskConical, Network, Search, Sparkles, Workflow } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useModelSettings } from "../_features/models/useModelSettings";

const filters = [
  { id: "all", label: "全部" },
  { id: "text", label: "文本" },
  { id: "image_generation", label: "图片" },
  { id: "video_generation", label: "视频" },
  { id: "audio_processing", label: "音频" },
] as const;

export function MivoModelCenter() {
  const settings = useModelSettings();
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [query, setQuery] = useState("");
  const visible = useMemo(() => settings.models.filter((model) => {
    if (filter === "text" && !model.capabilities.includes("text")) return false;
    if (filter !== "all" && filter !== "text" && !model.capabilities.includes(filter)) return false;
    return !query.trim() || `${model.name} ${model.providerName}`.toLowerCase().includes(query.trim().toLowerCase());
  }), [filter, query, settings.models]);
  const ready = settings.models.filter((model) => model.integrationStatus === "ready" && (model.configured || model.providerId === "codex_local")).length;

  return (
    <div className="mv-models">
      <header className="mv-page-heading">
        <div><span className="mv-overline">CAPABILITY CENTER</span><h1>模型与工作流</h1><p>统一管理文本 Agent、图片、视频与音频执行能力；默认模型会同步到对话和短剧工作台。</p></div>
        <div><span>{settings.models.length} 个模型</span><span className="ready">{ready} 个已就绪</span></div>
      </header>

      <section className="mv-model-nav">
        <Link className="active" href="/models"><Cpu size={15} />模型目录</Link>
        <Link href="/models/workflows"><Workflow size={15} />ComfyUI 工作流</Link>
        <Link href="/models/connections"><Network size={15} />连接与测试</Link>
      </section>

      <section className="mv-model-toolbar">
        <div>{filters.map((item) => <button type="button" key={item.id} className={filter === item.id ? "active" : ""} onClick={() => setFilter(item.id)}>{item.label}</button>)}</div>
        <label><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索模型或供应商" aria-label="搜索模型" /></label>
      </section>

      {settings.settingsNotice && <p className="mv-alert">{settings.settingsNotice}</p>}
      <section className="mv-model-grid">
        {visible.map((model) => {
          const kind = model.capabilities.includes("text") ? "text" : model.capabilities.includes("image_generation") ? "image" : model.capabilities.includes("video_generation") ? "video" : null;
          const isDefault = kind === "text" ? settings.selectedModelId === model.id : kind === "image" ? settings.preferences?.defaultImageModelId === model.id : kind === "video" ? settings.preferences?.defaultVideoModelId === model.id : false;
          return (
            <article className="mv-model-card" key={model.id}>
              <header><span><Cpu size={18} /></span><div><small>{model.providerName}</small><h2>{model.name}</h2></div><em className={model.configured || model.providerId === "codex_local" ? "ready" : ""}>{model.configured || model.providerId === "codex_local" ? "已配置" : model.integrationStatus === "ready" ? "缺凭证" : "待接入"}</em></header>
              <div className="mv-model-tags">{model.capabilities.map((capability) => <span className={`is-${capability}`} key={capability}>{capabilityLabel(capability)}</span>)}</div>
              <div className="mv-model-meta"><span>执行方式</span><strong>{model.executionMode === "async" ? "持久任务" : "同步"}</strong></div>
              <footer>
                <Link href="/models/connections"><FlaskConical size={13} />测试连接</Link>
                <button type="button" disabled={!kind || isDefault} onClick={() => { if (kind === "text") void settings.selectModel(model.id); if (kind === "image") void settings.selectMediaModel(model.id, "image"); if (kind === "video") void settings.selectMediaModel(model.id, "video"); }}>{isDefault ? <><CheckCircle2 size={13} />当前默认</> : "设为默认"}</button>
              </footer>
            </article>
          );
        })}
      </section>
      {!visible.length && <div className="mv-empty"><Sparkles size={24} /><strong>当前筛选没有模型</strong><p>请检查模型目录、筛选条件或供应商配置。</p></div>}
    </div>
  );
}

function capabilityLabel(value: string) {
  return ({ text: "文本 Agent", image_generation: "图片生成", image_processing: "图片处理", video_generation: "视频生成", video_processing: "视频处理", audio_generation: "音频生成", audio_processing: "音频处理", transcription: "语音转字幕" } as Record<string, string>)[value] ?? value;
}
