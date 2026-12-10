"use client";

import {
  Bot,
  Clapperboard,
  Cpu,
  FolderOpen,
  ListTodo,
  Moon,
  Plus,
  Sparkles,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useHealthStatus } from "../_features/health/useHealthStatus";
import { MivoThemeProvider, useMivoTheme } from "./mivoTheme";

const creationLinks = [
  { href: "/chat", label: "对话", icon: Bot },
  { href: "/drama", label: "短剧", icon: Clapperboard },
] as const;

const resourceLinks = [
  { href: "/assets", label: "素材库", icon: FolderOpen },
  { href: "/tasks", label: "任务队列", icon: ListTodo },
] as const;

export function MivoShell({ children }: { children: ReactNode }) {
  return (
    <MivoThemeProvider>
      <MivoApplicationShell>{children}</MivoApplicationShell>
    </MivoThemeProvider>
  );
}

function MivoApplicationShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { connected } = useHealthStatus();
  const { theme, setTheme } = useMivoTheme();
  const pageLabel = currentPageLabel(pathname);

  if (pathname.startsWith("/drama")) return children;

  return (
    <div className={`mv-app${pathname.startsWith("/chat") ? " is-chat" : ""}`}>
      <aside className="mv-rail" aria-label="MivoAi 主导航">
        <Link className="mv-brand" href="/">
          <span className="mv-brand-mark"><Sparkles size={19} /></span>
          <span className="mv-brand-copy">
            <strong>Mivo<span>Ai</span></strong>
            <small>Creative OS</small>
          </span>
        </Link>

        <Link className="mv-create" href="/chat">
          <span className="mv-create-icon"><Plus size={17} /></span>
          <span>
            <strong>新建创作</strong>
            <small>从一句想法开始</small>
          </span>
        </Link>

        <nav className="mv-nav">
          <span className="mv-nav-label">创作</span>
          {creationLinks.map(({ href, label, icon: Icon }) => (
            <RailLink key={href} href={href} label={label} active={pathname.startsWith(href)}>
              <Icon size={18} />
            </RailLink>
          ))}
          <span className="mv-nav-label mv-nav-label-space">资源</span>
          {resourceLinks.map(({ href, label, icon: Icon }) => (
            <RailLink key={href} href={href} label={label} active={pathname.startsWith(href)}>
              <Icon size={18} />
            </RailLink>
          ))}
        </nav>

        <div className="mv-rail-spacer" />

        <Link className={`mv-model-link ${pathname.startsWith("/models") ? "active" : ""}`} href="/models">
          <Cpu size={17} />
          <span>
            <strong>模型与工作流</strong>
            <small>Agent · ComfyUI</small>
          </span>
        </Link>

        <div className="mv-theme-switch" role="group" aria-label="界面主题">
          <button
            type="button"
            className={theme === "light" ? "active" : ""}
            aria-pressed={theme === "light"}
            aria-label="白色主题"
            title="白色主题"
            onClick={() => setTheme("light")}
          >
            <Sun size={14} />
          </button>
          <button
            type="button"
            className={theme === "dark" ? "active" : ""}
            aria-pressed={theme === "dark"}
            aria-label="黑色主题"
            title="黑色主题"
            onClick={() => setTheme("dark")}
          >
            <Moon size={14} />
          </button>
        </div>

        <div className="mv-runtime">
          <i className={connected ? "online" : ""} />
          <span>
            <strong>{connected ? "Agent 在线" : "Agent 离线"}</strong>
            <small>本地 Codex</small>
          </span>
        </div>
      </aside>

      <main className="mv-main">
        <div className="mv-ambient" aria-hidden="true" />
        <header className="mv-topbar">
          <div>
            <span className="mv-topbar-mark"><Sparkles size={13} /></span>
            <strong>{pageLabel}</strong>
          </div>
          <div className="mv-topbar-right">
            <span className={`mv-connection ${connected ? "online" : ""}`}>
              <i />
              {connected ? "Codex 已连接" : "Codex 未连接"}
            </span>
            <Link className="mv-topbar-link" href="/models">模型</Link>
            <Link className="mv-topbar-link" href="/tasks">任务队列</Link>
            <div className="mv-mobile-themes">
              <button
                type="button"
                className={theme === "light" ? "active" : ""}
                aria-label="白色主题"
                aria-pressed={theme === "light"}
                onClick={() => setTheme("light")}
              >
                <Sun size={13} />
              </button>
              <button
                type="button"
                className={theme === "dark" ? "active" : ""}
                aria-label="黑色主题"
                aria-pressed={theme === "dark"}
                onClick={() => setTheme("dark")}
              >
                <Moon size={13} />
              </button>
            </div>
          </div>
        </header>
        <div className="mv-page">{children}</div>
      </main>
    </div>
  );
}

function RailLink({
  href,
  label,
  active,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link className={`mv-nav-item ${active ? "active" : ""}`} href={href}>
      {children}
      <span>{label}</span>
    </Link>
  );
}

function currentPageLabel(pathname: string) {
  if (pathname === "/") return "创作总览";
  if (pathname.startsWith("/chat")) return "对话创作";
  if (pathname.startsWith("/drama")) return "短剧画布";
  if (pathname.startsWith("/assets")) return "素材库";
  if (pathname.startsWith("/tasks")) return "任务队列";
  if (pathname.startsWith("/models")) return "模型与工作流";
  return "MivoAi";
}
