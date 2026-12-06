"use client";

import { CheckCircle2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import type { DramaDocument, DramaDocumentKind } from "../_features/drama/types";

const titles: Record<DramaDocumentKind, string> = {
  brief: "创意 Brief",
  story_bible: "故事圣经",
  script: "剧本正文",
};

type Props = {
  kind: DramaDocumentKind;
  documents: DramaDocument[];
  saving: boolean;
  idea: string;
  onSave: (kind: DramaDocumentKind, title: string, content: string) => Promise<DramaDocument | null>;
  onApprove: (documentId: string) => Promise<DramaDocument | null>;
};

export function MivoDocumentEditor({ kind, documents, saving, idea, onSave, onApprove }: Props) {
  const current = documents.find((document) => document.kind === kind) ?? null;
  const [content, setContent] = useState("");

  useEffect(() => {
    setContent(current?.content ?? templateFor(kind, idea));
  }, [current?.content, current?.id, idea, kind]);

  const readOnly = current?.status === "approved";
  async function save() {
    if (!content.trim()) return;
    await onSave(kind, current?.title ?? titles[kind], content);
  }

  return (
    <div className="mv-document-editor">
      <header>
        <div>
          <strong>{titles[kind]}</strong>
          <small>{current ? `v${current.version} · ${current.status === "approved" ? "已审批" : "草稿"}` : "尚未创建"}</small>
        </div>
        <span>{content.length} 字</span>
      </header>
      <textarea
        value={content}
        readOnly={readOnly}
        onChange={(event) => setContent(event.target.value)}
        aria-label={`${titles[kind]}正文`}
      />
      <footer>
        <button type="button" disabled={saving || readOnly || !content.trim()} onClick={() => void save()}>
          <Save size={14} /> {saving ? "保存中…" : "保存草稿"}
        </button>
        <button type="button" disabled={saving || !current || current.status === "approved"} onClick={() => current && void onApprove(current.id)}>
          <CheckCircle2 size={14} /> 审批通过
        </button>
      </footer>
    </div>
  );
}

function templateFor(kind: DramaDocumentKind, idea: string) {
  if (kind === "brief") return [
    "一句话故事", idea || "待填写", "", "目标观众", "待填写", "", "视觉方向", "待填写", "", "制作约束", "单集时长、画幅、禁用元素与审核要求。",
  ].join("\n");
  if (kind === "story_bible") return [
    "核心角色", "- 姓名：", "- 身份：", "- 外貌与服装：", "- 性格、目标与缺陷：", "", "主要场景", "- 地点：", "- 时间与氛围：", "", "关键道具", "- 名称：", "- 剧情作用：", "", "连续性规则", "- 不得改变的设定：",
  ].join("\n");
  return [
    "第 1 集", "", "场次 1｜内景｜地点｜日 / 夜", "", "动作：", "", "角色：", "对白：",
  ].join("\n");
}
