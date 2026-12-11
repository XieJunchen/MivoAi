"use client";

import {
  ArrowUp,
  CircleStop,
  FileText,
  Film,
  LoaderCircle,
  Music2,
  Paperclip,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { uploadAssets } from "../_features/assets/api";
import type { ChatAttachment } from "../_features/chat/types";
import type { Model } from "../_features/models/types";
import { MivoSelect } from "../_components/ui/MivoSelect";
import { backendResourceUrl } from "../../shared/ui/backend-resource";

const maxAttachments = 12;
const maxAttachmentSize = 500 * 1024 * 1024;

type Props = {
  input: string;
  models: Model[];
  selectedModelId: string;
  sending: boolean;
  canSend: boolean;
  onChange: (value: string) => void;
  onModelChange: (modelId: string) => void;
  onSend: (attachments: ChatAttachment[]) => void;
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  const [dragging, setDragging] = useState(false);
  const hasContent = Boolean(input.trim() || attachments.length);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [input]);

  async function addFiles(files: File[]) {
    if (!files.length || uploading) return;
    const available = Math.max(0, maxAttachments - attachments.length);
    const selected = files.slice(0, available);
    if (!selected.length) {
      setAttachmentError(`最多添加 ${maxAttachments} 个附件`);
      return;
    }
    const oversized = selected.find((file) => file.size > maxAttachmentSize);
    if (oversized) {
      setAttachmentError(`文件过大：${oversized.name}`);
      return;
    }
    setUploading(true);
    setAttachmentError("");
    try {
      const { assetIds } = await uploadAssets(selected);
      const uploaded = selected.map((file, index) => ({
        id: assetIds[index],
        name: file.name || (file.type.startsWith("image/") ? "粘贴的图片.png" : "附件"),
        kind: attachmentKind(file),
        mimeType: file.type || null,
        size: file.size,
        url: `/api/assets/${assetIds[index]}`,
      }));
      setAttachments((current) => [...current, ...uploaded.filter((item) => item.id)]);
    } catch (error) {
      setAttachmentError((error as Error).message || "附件上传失败");
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!hasContent || !canSend || sending || uploading) return;
    onSend(attachments);
    setAttachments([]);
    setAttachmentError("");
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (hasContent && canSend && !sending && !uploading) {
        onSend(attachments);
        setAttachments([]);
        setAttachmentError("");
      }
    }
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const clipboard = event.clipboardData;
    const files = Array.from(clipboard.files);
    // Some browsers and apps expose a pasted screenshot only through items.
    const pasted = files.length
      ? files
      : Array.from(clipboard.items)
          .filter((item) => item.kind === "file")
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null);
    if (!pasted.length) return;
    event.preventDefault();
    void addFiles(pasted);
  }

  function drop(event: DragEvent<HTMLFormElement>) {
    event.preventDefault();
    setDragging(false);
    void addFiles(Array.from(event.dataTransfer.files));
  }

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    void addFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  }

  return (
    <form
      className={`mv-composer${dragging ? " is-dragging" : ""}`}
      onSubmit={submit}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      {(attachments.length > 0 || uploading) && (
        <div className="mv-composer-attachments">
          {attachments.map((attachment) => (
            <div className={`mv-composer-attachment is-${attachment.kind}`} key={attachment.id} title={attachment.name}>
              {attachment.kind === "image" ? (
                <img src={backendResourceUrl(attachment.url)} alt="" />
              ) : attachment.kind === "video" ? (
                <Film size={18} />
              ) : attachment.kind === "audio" ? (
                <Music2 size={18} />
              ) : (
                <FileText size={18} />
              )}
              <span>{attachment.name}</span>
              <button
                type="button"
                aria-label={`移除附件 ${attachment.name}`}
                onClick={() => setAttachments((current) => current.filter((item) => item.id !== attachment.id))}
              >
                <X size={12} />
              </button>
            </div>
          ))}
          {uploading && <span className="mv-composer-uploading"><LoaderCircle className="mv-spin" size={14} /> 上传中</span>}
        </div>
      )}
      {attachmentError && <p className="mv-composer-attachment-error">{attachmentError}</p>}
      <textarea
        ref={textareaRef}
        aria-label="发送消息"
        value={input}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
        onPaste={paste}
        placeholder="给 Agent 一个任务，或粘贴参考文件…"
        rows={2}
      />
      <div className="mv-composer-footer">
        <div className="mv-composer-tools">
          <input ref={fileInputRef} type="file" multiple hidden onChange={chooseFiles} />
          <button
            type="button"
            className="mv-composer-add"
            aria-label="添加参考文件"
            title="添加参考文件"
            disabled={uploading || sending}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={15} />
          </button>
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
            <button type="submit" disabled={!hasContent || !canSend || uploading} aria-label="发送消息"><ArrowUp size={18} /></button>
          )}
        </div>
      </div>
    </form>
  );
}

function attachmentKind(file: File): ChatAttachment["kind"] {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension && ["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(extension)) return "image";
  if (extension && ["mp4", "webm", "mov", "mkv", "avi"].includes(extension)) return "video";
  if (extension && ["mp3", "wav", "flac", "ogg", "m4a"].includes(extension)) return "audio";
  return "file";
}
