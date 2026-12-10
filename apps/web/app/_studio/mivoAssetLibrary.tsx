"use client";

import "../mivoDesign.css";

import {
  FileAudio,
  FileImage,
  FileText,
  Film,
  FolderOpen,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadAssets, uploadAssets } from "../_features/assets/api";
import type { AssetLibraryResponse, LibraryAsset } from "../_features/assets/types";
import { backendResourceUrl } from "../../shared/ui/backend-resource";

const filters = [
  { id: "all", label: "全部" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "file", label: "文件" },
] as const;

export function MivoAssetLibrary() {
  const [data, setData] = useState<AssetLibraryResponse>({ assets: [], summary: {} });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const [query, setQuery] = useState("");

  async function refresh() {
    setLoading(true);
    setError("");
    try { setData(await loadAssets()); }
    catch (cause) { setError((cause as Error).message); }
    finally { setLoading(false); }
  }

  useEffect(() => { void refresh(); }, []);

  async function upload(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    setError("");
    try { await uploadAssets(files); await refresh(); }
    catch (cause) { setError((cause as Error).message); }
    finally { setUploading(false); }
  }

  const visible = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return data.assets.filter((asset) => {
      if (filter !== "all" && asset.type !== filter) return false;
      if (!keyword) return true;
      return `${asset.id} ${asset.type} ${asset.mimeType ?? ""} ${asset.taskId ?? ""} ${asset.metadata.originalFilename ?? ""} ${asset.metadata.model ?? ""}`.toLowerCase().includes(keyword);
    });
  }, [data.assets, filter, query]);

  return (
    <div className="mv-assets">
      <header className="mv-page-heading">
        <div><span className="mv-overline">ASSET LIBRARY</span><h1>素材库</h1><p>上传与生成结果统一沉淀，供对话、短剧和后续任务持续复用。</p></div>
        <div><span>{data.assets.length} 个素材</span><span className="ready">本地持久化</span></div>
      </header>

      <section className="mv-asset-stats">
        <article><FileImage size={18} /><div><span>图片</span><strong>{data.summary.image ?? 0}</strong></div></article>
        <article><Film size={18} /><div><span>视频</span><strong>{data.summary.video ?? 0}</strong></div></article>
        <article><FileAudio size={18} /><div><span>音频</span><strong>{data.summary.audio ?? 0}</strong></div></article>
        <article><HardDrive size={18} /><div><span>占用空间</span><strong>{formatBytes(data.summary.totalSize ?? 0)}</strong></div></article>
      </section>

      <section className="mv-asset-toolbar">
        <div>{filters.map((item) => <button key={item.id} type="button" className={filter === item.id ? "active" : ""} onClick={() => setFilter(item.id)}>{item.label}<span>{item.id === "all" ? data.assets.length : data.assets.filter((asset) => asset.type === item.id).length}</span></button>)}</div>
        <label><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索文件名、模型或任务 ID" aria-label="搜索素材" /></label>
        <button type="button" onClick={() => void refresh()}><RefreshCw size={14} className={loading ? "mv-spin" : ""} />刷新</button>
        <label className="mv-upload"><Upload size={14} />{uploading ? "上传中…" : "上传素材"}<input type="file" multiple disabled={uploading} onChange={(event) => { void upload(Array.from(event.target.files ?? [])); event.target.value = ""; }} /></label>
      </section>

      {error && <p className="mv-alert">{error}</p>}
      {loading && !data.assets.length ? <div className="mv-empty"><LoaderCircle className="mv-spin" size={22} /><strong>正在读取素材</strong></div> : visible.length ? (
        <section className="mv-asset-grid">
          {visible.map((asset) => <AssetCard key={asset.id} asset={asset} />)}
        </section>
      ) : (
        <div className="mv-empty"><FolderOpen size={25} /><strong>{data.assets.length ? "没有匹配的素材" : "素材库还是空的"}</strong><p>{data.assets.length ? "调整筛选或搜索条件后重试。" : "上传参考素材或提交生成任务后，结果会出现在这里。"}</p></div>
      )}
    </div>
  );
}

function AssetCard({ asset }: { asset: LibraryAsset }) {
  return (
    <article className={`mv-asset-card is-${asset.type}`}>
      <div className="mv-asset-preview">
        {asset.type === "image" ? <img src={backendResourceUrl(asset.url)} alt="" loading="lazy" /> : asset.type === "video" ? <video src={backendResourceUrl(asset.url)} muted controls preload="metadata" /> : asset.type === "audio" ? <FileAudio size={30} /> : <FileText size={30} />}
        <span>{asset.type === "image" ? "图片" : asset.type === "video" ? "视频" : asset.type === "audio" ? "音频" : "文件"}</span>
      </div>
      <div className="mv-asset-copy">
        <strong>{String(asset.metadata.originalFilename ?? asset.id.slice(0, 10))}</strong>
        <p>{asset.width && asset.height ? `${asset.width} × ${asset.height}` : asset.mimeType || "未知格式"}{asset.size ? ` · ${formatBytes(asset.size)}` : ""}</p>
        <small>{formatTime(asset.createdAt)}{asset.taskId ? ` · ${asset.taskId.slice(0, 8)}` : ""}</small>
      </div>
    </article>
  );
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(value: string) {
  const date = new Date(value.replace(" ", "T") + "Z");
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { hour12: false });
}
