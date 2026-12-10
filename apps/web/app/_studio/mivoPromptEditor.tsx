"use client";

import { AudioLines, Image as ImageIcon, Video, X } from "lucide-react";
import { forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ClipboardEvent } from "react";
import { createPortal } from "react-dom";
import { backendResourceUrl } from "../../shared/ui/backend-resource";
import {
  activeMention,
  parsePromptReferences,
  serializePrompt,
  type PromptPart,
  type PromptReference,
  type ReferenceModality,
} from "../_features/drama/promptReferences";

export type PromptEditorHandle = { insertReference: (reference: PromptReference) => void };

type Props = {
  parts: PromptPart[];
  references: PromptReference[];
  assetUrls: Record<string, string>;
  disabled?: boolean;
  onChange: (parts: PromptPart[]) => void;
  onCommit: (parts: PromptPart[]) => void;
};

export function ReferencePreview({ reference, url }: { reference: PromptReference; url?: string }) {
  const source = referenceUrl(reference.assetId, url);
  return (
    <span className="drama-reference-preview" aria-hidden="true">
      {reference.modality === "image" ? <>
        <ImageIcon size={16} />
        <img src={source} alt="" draggable={false} onError={(event) => { event.currentTarget.hidden = true; }} />
      </> : reference.modality === "video" ? <>
        <Video size={16} />
        <video src={source} muted preload="metadata" playsInline onError={(event) => { event.currentTarget.hidden = true; }} />
      </> : <AudioLines size={16} />}
    </span>
  );
}

export function ReferenceButton({ reference, url, disabled, onInsert, onRemove }: {
  reference: PromptReference;
  url?: string;
  disabled?: boolean;
  onInsert: () => void;
  onRemove: () => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<{ top: number; left: number; width: number; height: number }>();
  const previewId = useId();
  const showPreview = () => {
    if (reference.modality === "audio" || !buttonRef.current) return;
    const bounds = buttonRef.current.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    const height = Math.min(260, window.innerHeight - 16);
    const top = bounds.top >= height + 16 ? bounds.top - height - 8 : bounds.bottom + 8;
    setPreview({
      top: Math.max(8, Math.min(top, window.innerHeight - height - 8)),
      left: Math.max(8, Math.min(bounds.left + bounds.width / 2 - width / 2, window.innerWidth - width - 8)),
      width,
      height,
    });
  };
  const previewOpen = Boolean(preview);
  useEffect(() => {
    if (!previewOpen) return;
    const close = () => setPreview(undefined);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [previewOpen]);

  return <div className="drama-reference-thumbnail">
    <button
      ref={buttonRef}
      type="button"
      className="drama-reference-item"
      aria-label={`插入 @${reference.label}`}
      aria-describedby={preview ? previewId : undefined}
      disabled={disabled}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") showPreview(); }}
      onPointerLeave={() => setPreview(undefined)}
      onPointerDown={() => setPreview(undefined)}
      onFocus={showPreview}
      onBlur={() => setPreview(undefined)}
      onKeyDown={(event) => { if (event.key === "Escape") setPreview(undefined); }}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onInsert}
    >
      <ReferencePreview reference={reference} url={url} />
      <span className="drama-reference-label">{reference.label.split(" ").at(-1)}</span>
    </button>
    <button
      type="button"
      className="drama-reference-remove"
      aria-label={`移除 @${reference.label} 引用`}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => { setPreview(undefined); onRemove(); }}
    >
      <X size={12} />
    </button>
    {preview && createPortal(
      <div id={previewId} className="drama-reference-hover-preview" role="tooltip" style={preview}>
        {reference.modality === "image"
          ? <img src={referenceUrl(reference.assetId, url)} alt={reference.label} />
          : <video src={referenceUrl(reference.assetId, url)} muted preload="metadata" playsInline />}
        <span>{reference.label}</span>
      </div>,
      document.body,
    )}
  </div>;
}

function referenceUrl(assetId: string, url?: string) {
  return backendResourceUrl(url ?? `/api/assets/${encodeURIComponent(assetId)}`);
}

function readParts(root: Node): PromptPart[] {
  const parts: PromptPart[] = [];
  const appendText = (text: string) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.type === "text") last.text += text;
    else parts.push({ type: "text", text });
  };
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) return appendText(node.textContent ?? "");
    if (node instanceof HTMLElement) {
      if (node.dataset.editorEnd) return;
      if (node.dataset.assetId && node.dataset.modality) {
        parts.push({
          type: "reference",
          assetId: node.dataset.assetId,
          modality: node.dataset.modality as ReferenceModality,
          label: node.dataset.label ?? "",
        });
        return;
      }
      if (node.tagName === "BR") return appendText("\n");
      if (["DIV", "P"].includes(node.tagName) && parts.length) {
        const last = parts.at(-1);
        if (last?.type !== "text" || !last.text.endsWith("\n")) appendText("\n");
      }
    }
    node.childNodes.forEach(visit);
  };
  root.childNodes.forEach(visit);
  return parts;
}

function selectionOffsets(editor: HTMLElement) {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return undefined;
  const lengthTo = (node: Node, offset: number) => {
    const prefix = document.createRange();
    prefix.selectNodeContents(editor);
    prefix.setEnd(node, offset);
    return serializePrompt(readParts(prefix.cloneContents()), []).length;
  };
  return {
    start: lengthTo(range.startContainer, range.startOffset),
    end: lengthTo(range.endContainer, range.endOffset),
  };
}

function restoreSelection(editor: HTMLElement, start: number, end = start) {
  const range = document.createRange();
  const locate = (offset: number): { node: Node; offset: number } => {
    let remaining = offset;
    for (let index = 0; index < editor.childNodes.length; index++) {
      const node = editor.childNodes[index];
      if (node.nodeType === Node.TEXT_NODE) {
        const length = node.textContent?.length ?? 0;
        if (remaining <= length) return { node, offset: remaining };
        remaining -= length;
      } else if (node instanceof HTMLElement && node.dataset.assetId) {
        const length = `@${node.dataset.label}`.length;
        if (remaining === 0) return { node: editor, offset: index };
        if (remaining <= length) return { node: editor, offset: index + 1 };
        remaining -= length;
      }
    }
    return { node: editor, offset: editor.childNodes.length };
  };
  const from = locate(start);
  const to = locate(end);
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export const PromptEditor = forwardRef<PromptEditorHandle, Props>(function PromptEditor({
  parts, references, assetUrls, disabled, onChange, onCommit,
}, ref) {
  const editorRef = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const lastSelection = useRef<{ start: number; end: number } | undefined>(undefined);
  const history = useRef<PromptPart[][]>([parts]);
  const historyIndex = useRef(0);
  const [menu, setMenu] = useState<{ start: number; end: number; query: string; top: number; left: number }>();
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const candidates = references.filter((reference) =>
    reference.label.replaceAll(" ", "").includes((menu?.query ?? "").replaceAll(" ", "").replace("语音", "音频")),
  );

  const normalize = (value: PromptPart[]) => value.flatMap((part): PromptPart[] =>
    part.type === "text" ? parsePromptReferences(part.text, references) : [{
      ...part,
      label: references.find((item) => item.assetId === part.assetId && item.modality === part.modality)?.label ?? part.label,
    }],
  );

  const renderParts = (value: PromptPart[]) => {
    const editor = editorRef.current;
    if (!editor) return;
    const fragment = document.createDocumentFragment();
    for (const part of value) {
      if (part.type === "text") {
        fragment.append(document.createTextNode(part.text));
        continue;
      }
      const available = references.some((item) => item.assetId === part.assetId && item.modality === part.modality);
      const mention = document.createElement("span");
      mention.className = `drama-prompt-mention${available ? "" : " is-missing"}`;
      mention.contentEditable = "false";
      mention.dataset.assetId = part.assetId;
      mention.dataset.modality = part.modality;
      mention.dataset.label = part.label;
      mention.setAttribute("aria-label", `@${part.label}${available ? "" : "，素材已移除"}`);
      mention.title = available ? `@${part.label}` : `${part.label}已移除，请重新选择参考素材`;
      if (available && part.modality !== "audio") {
        const thumbnail = document.createElement(part.modality === "image" ? "img" : "video");
        thumbnail.src = referenceUrl(part.assetId, assetUrls[part.assetId]);
        thumbnail.draggable = false;
        if (thumbnail instanceof HTMLVideoElement) {
          thumbnail.muted = true;
          thumbnail.preload = "metadata";
          thumbnail.playsInline = true;
        } else thumbnail.alt = "";
        thumbnail.onerror = () => { thumbnail.hidden = true; };
        mention.append(thumbnail);
      }
      mention.append(document.createTextNode(`${part.modality === "audio" ? "♫ " : ""}${part.label}${available ? "" : "（已移除）"}`));
      fragment.append(mention);
    }
    const last = value.at(-1);
    if (!value.length || (last?.type === "text" && last.text.endsWith("\n"))) {
      const end = document.createElement("br");
      end.dataset.editorEnd = "true";
      fragment.append(end);
    }
    editor.replaceChildren(fragment);
    editor.dataset.empty = String(value.length === 0);
  };

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor || composing.current) return;
    const next = normalize(parts);
    const assetsKey = JSON.stringify([references, assetUrls]);
    const last = next.at(-1);
    const needsEndMarker = last?.type === "text" && last.text.endsWith("\n") && !editor.querySelector("[data-editor-end]");
    if (!needsEndMarker && JSON.stringify(readParts(editor)) === JSON.stringify(next) && editor.dataset.assetsKey === assetsKey) return;
    const selection = selectionOffsets(editor);
    renderParts(next);
    editor.dataset.assetsKey = assetsKey;
    if (selection) restoreSelection(editor, selection.start, selection.end);
  });

  const updateMenu = () => {
    const editor = editorRef.current;
    if (!editor || composing.current) return;
    const offsets = selectionOffsets(editor);
    if (!offsets) return;
    lastSelection.current = offsets;
    const selection = window.getSelection();
    if (!selection?.rangeCount || offsets.start !== offsets.end) {
      setMenu(undefined);
      return;
    }
    const caretRange = selection.getRangeAt(0);
    const prefixRange = document.createRange();
    prefixRange.selectNodeContents(editor);
    prefixRange.setEnd(caretRange.startContainer, caretRange.startOffset);
    const prefixParts = normalize(readParts(prefixRange.cloneContents()));
    const mention = activeMention(prefixParts);
    const matchingReferences = !mention ? [] : references.filter((reference) =>
      reference.label.replaceAll(" ", "").includes(mention.query.replaceAll(" ", "").replace("语音", "音频")),
    );
    if (!mention || (mention.query && !matchingReferences.length)) {
      setMenu(undefined);
      return;
    }
    const caret = caretRange.getBoundingClientRect();
    const bounds = editor.getBoundingClientRect();
    const x = caret?.width || caret?.height ? caret.x : bounds.x + 12;
    const y = caret?.width || caret?.height ? caret.bottom : bounds.y + 30;
    const nextMenu = {
      start: offsets.start - mention.length,
      end: offsets.end,
      query: mention.query,
      top: Math.min(y + 6, window.innerHeight - 260),
      left: Math.max(8, Math.min(x, window.innerWidth - 288)),
    };
    if (menu?.start !== nextMenu.start || menu.query !== nextMenu.query) setActiveIndex(0);
    setMenu(nextMenu);
  };

  const publish = () => {
    const editor = editorRef.current;
    if (!editor || composing.current) return;
    const next = normalize(readParts(editor));
    editor.dataset.empty = String(next.length === 0);
    if (JSON.stringify(history.current[historyIndex.current]) !== JSON.stringify(next)) {
      history.current = [...history.current.slice(0, historyIndex.current + 1), next].slice(-100);
      historyIndex.current = history.current.length - 1;
    }
    onChange(next);
    updateMenu();
  };

  const insert = (text: string | PromptReference, replaceMention = false) => {
    const editor = editorRef.current;
    if (!editor || disabled) return;
    editor.focus({ preventScroll: true });
    const length = serializePrompt(readParts(editor), references).length;
    const saved = replaceMention && menu ? menu : lastSelection.current ?? { start: length, end: length };
    restoreSelection(editor, saved.start, saved.end);
    const range = window.getSelection()?.getRangeAt(0);
    if (!range) return;
    range.deleteContents();
    const node = document.createTextNode(typeof text === "string" ? text : `@${text.label} `);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    publish();
    setMenu(undefined);
  };

  useImperativeHandle(ref, () => ({ insertReference: (reference) => insert(reference) }));

  const copySelection = (event: ClipboardEvent<HTMLDivElement>) => {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", serializePrompt(readParts(selection.getRangeAt(0).cloneContents()), references));
    return selection;
  };

  return <>
    <div
      ref={editorRef}
      className="drama-prompt-input nodrag nowheel"
      role="textbox"
      aria-label="提示词"
      aria-multiline="true"
      aria-readonly={disabled}
      aria-autocomplete="list"
      aria-controls={menu ? listId : undefined}
      aria-activedescendant={menu && candidates.length ? `${listId}-${activeIndex}` : undefined}
      data-placeholder="描述你想生成的内容，输入 @ 引用素材"
      contentEditable={!disabled}
      suppressContentEditableWarning
      onInput={publish}
      onCompositionStart={() => { composing.current = true; setMenu(undefined); }}
      onCompositionEnd={() => { composing.current = false; publish(); }}
      onMouseUp={updateMenu}
      onKeyUp={(event) => {
        if (["ArrowLeft", "ArrowRight", "Home", "End", "ArrowDown", "ArrowUp"].includes(event.key)) updateMenu();
      }}
      onClick={updateMenu}
      onBlur={() => {
        setMenu(undefined);
        if (editorRef.current) onCommit(normalize(readParts(editorRef.current)));
      }}
      onPaste={(event) => {
        event.preventDefault();
        lastSelection.current = selectionOffsets(event.currentTarget);
        insert(event.clipboardData.getData("text/plain"));
      }}
      onCopy={copySelection}
      onCut={(event) => {
        const selection = copySelection(event);
        if (!selection || disabled) return;
        selection.deleteFromDocument();
        publish();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
          event.preventDefault();
          const direction = event.key.toLowerCase() === "y" || event.shiftKey ? 1 : -1;
          historyIndex.current = Math.max(0, Math.min(history.current.length - 1, historyIndex.current + direction));
          const next = normalize(history.current[historyIndex.current]);
          renderParts(next);
          restoreSelection(event.currentTarget, serializePrompt(next, references).length);
          onChange(next);
          setMenu(undefined);
        } else if (menu && ["ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault();
          setActiveIndex((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + candidates.length) % Math.max(1, candidates.length));
        } else if (menu && candidates.length && ["Enter", "Tab"].includes(event.key)) {
          event.preventDefault();
          insert(candidates[activeIndex] ?? candidates[0], true);
        } else if (event.key === "Escape") {
          setMenu(undefined);
        } else if (event.key === "Enter") {
          event.preventDefault();
          lastSelection.current = selectionOffsets(event.currentTarget);
          insert("\n");
        }
      }}
    />
    {menu && createPortal(
      <div
        id={listId}
        className="drama-prompt-reference-menu"
        role="listbox"
        aria-label="选择引用素材"
        style={{ top: Math.max(8, menu.top), left: menu.left }}
        onMouseDown={(event) => event.preventDefault()}
        onWheel={(event) => event.stopPropagation()}
      >
        {candidates.length ? candidates.map((reference, index) => <button
          type="button"
          key={`${reference.modality}-${reference.assetId}`}
          role="option"
          id={`${listId}-${index}`}
          aria-selected={index === activeIndex}
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => insert(reference, true)}
        >
          <ReferencePreview reference={reference} url={assetUrls[reference.assetId]} />
          <span>{reference.label}</span>
        </button>) : <p>请先添加参考素材</p>}
      </div>,
      document.body,
    )}
  </>;
});
