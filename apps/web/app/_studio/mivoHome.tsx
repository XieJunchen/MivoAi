"use client";

import "../mivoDesign.css";

import {
  ArrowRight,
  Bot,
  Clapperboard,
  FolderOpen,
  ListTodo,
  Sparkles,
} from "lucide-react";
import NextImage from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { loadAssets } from "../_features/assets/api";
import { loadDramaProjects } from "../_features/drama/api";
import type { DramaProject } from "../_features/drama/types";
import { loadTaskCenter } from "../_features/tasks/api";

type HomeSnapshot = {
  assets: number;
  drama: DramaProject[];
  tasks: number;
  activeTasks: number;
};

const emptySnapshot: HomeSnapshot = {
  assets: 0,
  drama: [],
  tasks: 0,
  activeTasks: 0,
};

export function MivoHome() {
  const [snapshot, setSnapshot] = useState<HomeSnapshot>(emptySnapshot);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      loadDramaProjects(4),
      loadAssets(1),
      loadTaskCenter(200),
    ]).then(([dramaResult, assetResult, taskResult]) => {
      if (cancelled) return;
      const drama = dramaResult.status === "fulfilled" ? dramaResult.value : [];
      const assets = assetResult.status === "fulfilled" ? assetResult.value.assets.length : 0;
      const tasks = taskResult.status === "fulfilled" ? taskResult.value.tasks.filter((task) => task.taskType !== "text") : [];
      setSnapshot({
        drama,
        assets,
        tasks: tasks.length,
        activeTasks: tasks.filter((task) => ["pending", "queued", "running"].includes(task.status)).length,
      });
    });
    return () => { cancelled = true; };
  }, []);

  const recentDrama = snapshot.drama.slice(0, 3);

  return (
    <div className="mv-home">
      <section className="mv-home-hero">
        <div className="mv-home-copy">
          <span className="mv-overline">MIVOAI / CREATIVE OPERATING SYSTEM</span>
          <h1>把想法放进一条<span>真正能继续工作的创作链路。</span></h1>
          <p>
            对话负责理解和拆解，短剧画布负责组织剧本、资产、分镜与成片。
            本地 Agent 和 ComfyUI 提供执行能力，素材与任务保持同一条生产记录。
          </p>
          <div className="mv-home-actions">
            <Link href="/chat">开始对话创作 <ArrowRight size={16} /></Link>
            <Link href="/drama">打开短剧画布 <Clapperboard size={16} /></Link>
          </div>
          <div className="mv-home-stats" aria-label="创作数据">
            <span><strong>{snapshot.drama.length}</strong> 个短剧项目</span>
            <span><strong>{snapshot.assets}</strong> 个素材</span>
            <span><strong>{snapshot.activeTasks}</strong> 个执行中任务</span>
          </div>
        </div>
        <div className="mv-home-symbol" aria-hidden="true">
          <span className="ring ringOne" />
          <span className="ring ringTwo" />
          <span className="core"><Sparkles size={26} /></span>
          <i className="node nodeOne" />
          <i className="node nodeTwo" />
          <i className="node nodeThree" />
          <b className="beam beamOne" />
          <b className="beam beamTwo" />
        </div>
      </section>

      <section className="mv-entry-grid" aria-label="创作入口">
        <Link className="mv-entry-card mv-entry-chat" href="/chat">
          <div className="mv-entry-visual">
            <NextImage src="/inspiration-grid.png" alt="" fill priority sizes="(max-width: 900px) 100vw, 50vw" />
            <span className="mv-entry-scrim" />
            <span className="mv-entry-icon"><Bot size={22} /></span>
            <span className="mv-entry-link">进入对话 <ArrowRight size={15} /></span>
          </div>
          <div className="mv-entry-body">
            <span>01 / AGENT</span>
            <h2>对话创作</h2>
            <p>让 Agent 读取上下文、拆解任务、调用模型与工具，把一次对话延续成可追踪的项目。</p>
            <ul>
              <li>本地 Codex</li>
              <li>会话历史</li>
              <li>模型与工具上下文</li>
            </ul>
          </div>
        </Link>

        <Link className="mv-entry-card mv-entry-drama" href="/drama">
          <div className="mv-entry-visual">
            <NextImage src="/demo-city.png" alt="" fill priority sizes="(max-width: 900px) 100vw, 50vw" />
            <span className="mv-entry-scrim" />
            <div className="mv-mini-canvas" aria-hidden="true">
              <span className="mv-mini-node script">剧本</span>
              <span className="mv-mini-node asset">资产</span>
              <span className="mv-mini-node shot">镜头</span>
              <span className="mv-mini-node clip">视频</span>
              <svg viewBox="0 0 460 220">
                <path d="M50 46 C142 46, 106 122, 190 122" />
                <path d="M224 108 C274 66, 306 54, 350 54" />
                <path d="M226 136 C275 174, 328 178, 384 158" />
              </svg>
            </div>
            <span className="mv-entry-icon"><Clapperboard size={22} /></span>
            <span className="mv-entry-link">进入画布 <ArrowRight size={15} /></span>
          </div>
          <div className="mv-entry-body">
            <span>02 / DRAMA CANVAS</span>
            <h2>短剧工作台</h2>
            <p>用可拖拽画布串联故事、分集、角色、分镜、镜头视频与最终输出。</p>
            <ul>
              <li>无限画布</li>
              <li>资产连续性</li>
              <li>逐镜生产</li>
            </ul>
          </div>
        </Link>
      </section>

      <section className="mv-home-bottom">
        <div className="mv-recent">
          <div className="mv-section-head">
            <div><span>最近项目</span><small>继续上次的创作现场</small></div>
            <Link href="/drama">全部项目 <ArrowRight size={14} /></Link>
          </div>
          {recentDrama.length ? (
            <div className="mv-recent-list">
              {recentDrama.map((project) => (
                <Link key={project.id} href="/drama" className="mv-recent-project">
                  <span className="mv-recent-art"><Clapperboard size={17} /></span>
                  <span>
                    <strong>{project.title}</strong>
                    <small>{project.visualStyle} · {project.activeStage}</small>
                  </span>
                  <ArrowRight size={15} />
                </Link>
              ))}
            </div>
          ) : (
            <div className="mv-recent-empty">
              <Clapperboard size={20} />
              <span><strong>还没有短剧项目</strong><small>从一个故事种子开始建立第一张制作画布。</small></span>
              <Link href="/drama">新建 short drama</Link>
            </div>
          )}
        </div>

        <div className="mv-quick-resources">
          <Link href="/assets">
            <span><FolderOpen size={19} /></span>
            <div><strong>素材库</strong><small>{snapshot.assets} 个素材可以复用</small></div>
            <ArrowRight size={15} />
          </Link>
          <Link href="/tasks">
            <span><ListTodo size={19} /></span>
            <div><strong>任务队列</strong><small>{snapshot.activeTasks ? `${snapshot.activeTasks} 个任务执行中` : `${snapshot.tasks} 个历史任务`}</small></div>
            <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </div>
  );
}
