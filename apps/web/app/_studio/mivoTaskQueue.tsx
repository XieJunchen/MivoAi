"use client";

import "../mivoDesign.css";

import {
  CheckCircle2,
  CircleDot,
  Clock3,
  ListTodo,
  LoaderCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { mediaAssetUrl } from "../_features/media/api";
import { loadTaskCenter, retryMediaTask, retryMediaTasks } from "../_features/tasks/api";
import type { TaskCenterItem, TaskCenterResponse } from "../_features/tasks/types";

type Filter = "all" | "active" | "succeeded" | "failed";
const filters = [
  { id: "all", label: "全部", icon: ListTodo },
  { id: "active", label: "执行中", icon: Clock3 },
  { id: "succeeded", label: "已完成", icon: CheckCircle2 },
  { id: "failed", label: "失败", icon: TriangleAlert },
] as const;

export function MivoTaskQueue() {
  const [data, setData] = useState<TaskCenterResponse>({ tasks: [], summary: {} });
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState<string[]>([]);
  const [batchRetrying, setBatchRetrying] = useState(false);
  const [error, setError] = useState("");

  async function refresh(silent = false) {
    if (!silent) setLoading(true);
    setError("");
    try { setData(await loadTaskCenter()); }
    catch (cause) { setError((cause as Error).message); }
    finally { if (!silent) setLoading(false); }
  }

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(true), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const mediaTasks = useMemo(() => data.tasks.filter((task) => task.taskType !== "text"), [data.tasks]);
  const counts = useMemo(() => ({
    all: mediaTasks.length,
    active: mediaTasks.filter((task) => ["pending", "queued", "running"].includes(task.status)).length,
    succeeded: mediaTasks.filter((task) => ["succeeded", "completed"].includes(task.status)).length,
    failed: mediaTasks.filter((task) => ["failed", "error", "canceled"].includes(task.status)).length,
  }), [mediaTasks]);
  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return mediaTasks.filter((task) => {
      const filterMatch = filter === "all" || (filter === "active" && ["pending", "queued", "running"].includes(task.status)) || (filter === "succeeded" && ["succeeded", "completed"].includes(task.status)) || (filter === "failed" && ["failed", "error", "canceled"].includes(task.status));
      if (!filterMatch) return false;
      return !keyword || `${task.id} ${task.prompt} ${task.providerName} ${task.modelName} ${task.taskType}`.toLowerCase().includes(keyword);
    });
  }, [filter, mediaTasks, query]);

  async function retry(taskId: string) {
    setRetrying((items) => [...items, taskId]);
    try { await retryMediaTask(taskId); await refresh(true); }
    catch (cause) { setError((cause as Error).message); }
    finally { setRetrying((items) => items.filter((id) => id !== taskId)); }
  }

  async function retryFailed() {
    const ids = visible.filter((task) => ["failed", "error", "canceled"].includes(task.status)).slice(0, 20).map((task) => task.id);
    if (!ids.length || !window.confirm(`将重试 ${ids.length} 个失败任务，这会重新占用模型或 GPU。是否继续？`)) return;
    setBatchRetrying(true);
    try { const result = await retryMediaTasks(ids); if (result.failures.length) setError(`${result.tasks.length} 个已提交，${result.failures.length} 个失败。`); await refresh(true); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBatchRetrying(false); }
  }

  return (
    <div className="mv-tasks">
      <header className="mv-page-heading">
        <div><span className="mv-overline">PRODUCTION QUEUE</span><h1>任务队列</h1><p>统一跟踪图片、视频、音频与处理任务。失败任务保留原始参数，可从断点继续。</p></div>
        <div><span>{counts.all} 个任务</span><span className={counts.active ? "warn" : "ready"}>{counts.active ? `${counts.active} 个执行中` : "队列空闲"}</span></div>
      </header>

      <section className="mv-task-toolbar">
        <div>{filters.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={filter === id ? "active" : ""} onClick={() => setFilter(id)}><Icon size={14} />{label}<span>{counts[id]}</span></button>)}</div>
        <label><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索提示词、模型或任务 ID" aria-label="搜索任务" /></label>
        <button type="button" onClick={() => void refresh()}><RefreshCw size={14} className={loading ? "mv-spin" : ""} />刷新</button>
        <button type="button" disabled={batchRetrying || !counts.failed} onClick={() => void retryFailed()}><RotateCcw size={14} className={batchRetrying ? "mv-spin" : ""} />重试失败项</button>
      </section>

      {error && <p className="mv-alert">{error}</p>}
      <section className="mv-task-list">
        {visible.map((task) => <TaskRow key={task.id} task={task} retrying={retrying.includes(task.id)} onRetry={() => void retry(task.id)} />)}
        {loading && !visible.length && <div className="mv-empty"><LoaderCircle className="mv-spin" size={22} /><strong>正在读取任务</strong></div>}
        {!loading && !visible.length && <div className="mv-empty"><CircleDot size={24} /><strong>当前筛选没有任务</strong><p>提交生成后会在这里持续保留状态与结果。</p></div>}
      </section>
    </div>
  );
}

function TaskRow({ task, retrying, onRetry }: { task: TaskCenterItem; retrying: boolean; onRetry: () => void }) {
  const status = taskStatus(task.status);
  const failed = ["failed", "error", "canceled"].includes(task.status);
  return (
    <article className="mv-task-row">
      <span className={`mv-task-state ${status.className}`}>{status.icon}</span>
      <div className="mv-task-main">
        <header><strong>{taskTypeLabel(task.taskType)}</strong><span className={status.className}>{status.label}</span></header>
        <p>{cleanPrompt(task.prompt)}</p>
        <div className="mv-task-meta"><span>{task.providerName}</span><span>{task.modelName}</span><span>{formatTime(task.createdAt)}</span><code>{task.id.slice(0, 8)}</code></div>
        {task.progress != null && ["pending", "queued", "running"].includes(task.status) && <div className="mv-task-progress"><span style={{ width: `${Math.max(task.progress, 2)}%` }} /><strong>{task.progress}%</strong></div>}
        {task.errorMessage && <p className="mv-task-error">{task.errorMessage}</p>}
      </div>
      {task.resultAssetIds.length ? <div className="mv-task-results">{task.resultAssetIds.slice(0, 3).map((id) => task.taskType === "video_generation" ? <video key={id} src={mediaAssetUrl(id)} muted /> : <img key={id} src={mediaAssetUrl(id)} alt="" loading="lazy" />)}</div> : null}
      {failed && task.taskType !== "text" && <button type="button" className="mv-task-retry" disabled={retrying} onClick={onRetry}>{retrying ? <LoaderCircle className="mv-spin" size={14} /> : <RotateCcw size={14} />}{retrying ? "提交中" : "重试"}</button>}
    </article>
  );
}

function taskStatus(status: string) {
  if (["pending", "queued"].includes(status)) return { label: "排队中", className: "queued", icon: <Clock3 size={16} /> };
  if (status === "running") return { label: "执行中", className: "running", icon: <Play size={16} /> };
  if (["succeeded", "completed"].includes(status)) return { label: "已完成", className: "succeeded", icon: <CheckCircle2 size={16} /> };
  return { label: status === "canceled" ? "已取消" : "失败", className: "failed", icon: <TriangleAlert size={16} /> };
}

function taskTypeLabel(type: string) {
  return ({ image_generation: "图片生成", image_processing: "图片处理", video_generation: "视频生成", video_processing: "视频处理", audio_processing: "音频处理", transcription: "语音转字幕" } as Record<string, string>)[type] ?? type;
}

function cleanPrompt(prompt: string) {
  const marker = "【短剧工作台上下文】";
  if (!prompt.startsWith(marker)) return prompt.slice(0, 280);
  const index = prompt.indexOf("\n\n用户消息：\n");
  return (index >= 0 ? prompt.slice(index + 9) : prompt).slice(0, 280);
}

function formatTime(value: string) {
  const date = new Date(value.replace(" ", "T") + "Z");
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}
