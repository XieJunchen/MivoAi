import type { Metadata } from "next";
import "./globals.css";
import "./theme.css";
import "./drama-workspace.css";
import "./studio-ui.css";
import "./mivo.css";
import "./mivoDesign.css";
import { MivoShell } from "./_studio/mivoShell";

export const metadata: Metadata = {
  title: "MivoAi - Agent 创作系统",
  description: "连接本地 Codex 与 ComfyUI 的多模态创作平台",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>
        <MivoShell>{children}</MivoShell>
      </body>
    </html>
  );
}
