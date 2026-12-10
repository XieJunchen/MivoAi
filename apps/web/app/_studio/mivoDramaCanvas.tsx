"use client";

import {
  addEdge,
  Background,
  BackgroundVariant,
  BaseEdge,
  ConnectionMode,
  EdgeLabelRenderer,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeChange,
  type NodeProps,
  type Viewport,
} from "@xyflow/react";
import {
  ArrowUpRight,
  AudioLines,
  Check,
  FileText,
  Focus,
  Hand,
  Image as ImageIcon,
  LoaderCircle,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  RotateCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Video,
  WandSparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { backendResourceUrl } from "../../shared/ui/backend-resource";
import { apiFetch, requireJson } from "../_shared/api/client";
import { loadModelCatalog } from "../_features/models/api";
import type { Model } from "../_features/models/types";
import { loadAssets, uploadAssets } from "../_features/assets/api";
import type { LibraryAsset } from "../_features/assets/types";
import {
  collectPromptReferences,
  missingPromptReferences,
  referenceAssetGroups,
  resolvePromptDocument,
  serializePrompt,
  type PromptPart,
  type PromptReference,
} from "../_features/drama/promptReferences";
import { PromptEditor, ReferenceButton, type PromptEditorHandle } from "./mivoPromptEditor";
import { MivoSelect } from "../_components/ui/MivoSelect";
import { useMivoTheme } from "./mivoTheme";
import { createMediaTask, pollMediaTask } from "../_features/media/api";
import {
  createCanvasLayout,
  createCanvasNode,
  type CanvasCardKind,
  type CanvasMedia,
  type CanvasModality,
  type CanvasNode,
  type CanvasNodeData,
  type CanvasSnapshot,
  type ProductionCard,
} from "../_features/drama/canvas";

type CardData = {
  title: string;
  description: string;
  production?: ProductionCard;
  nodeData?: CanvasNodeData;
  connectedMedia?: CanvasMedia;
  connectedText?: string;
  onAddDisplayContent?: () => void;
  onReferenceAgent?: () => void;
};
type GraphNode = Node<CardData, "card">;
type GraphEdge = Edge<{ onDelete: () => void }>;
type CanvasViewportPreference = Viewport & { width?: number; height?: number };
type ConnectionDraft = {
  nodeId: string;
  handleType: "source" | "target";
};
type CanvasContextMenu = {
  left: number;
  top: number;
  flowPosition: { x: number; y: number };
  nodeId?: string;
  edgeId?: string;
  connection?: ConnectionDraft;
};
type LayoutPatch = Partial<
  Pick<CanvasSnapshot, "nodes" | "edges" | "viewport">
>;

const fitOptions = { padding: 0.1, maxZoom: 1.2 };
const maxTitle = 80;
const maxNote = 2000;
const canvasCardOptions: { kind: CanvasCardKind; modality: CanvasModality; label: string }[] = [
  { kind: "display", modality: "text", label: "展示文本" },
  { kind: "display", modality: "image", label: "展示图片" },
  { kind: "display", modality: "video", label: "展示视频" },
  { kind: "display", modality: "audio", label: "展示语音" },
  { kind: "generation", modality: "text", label: "生成文本" },
  { kind: "generation", modality: "image", label: "生成图片" },
  { kind: "generation", modality: "video", label: "生成视频" },
  { kind: "generation", modality: "audio", label: "生成语音" },
  { kind: "operation", modality: "audio", label: "提取音频" },
  { kind: "operation", modality: "video", label: "视频超分" },
  { kind: "operation", modality: "text", label: "语音转文字" },
];
type ModelParameter = NonNullable<Model["parameters"]>[number];

function semanticParameter(model: Model | undefined, semantic: string) {
  const aliases: Record<string, string[]> = {
    aspectRatio: ["aspectratio", "aspect_ratio", "ratio"],
    resolution: ["resolution", "quality"],
    duration: ["duration", "durationseconds", "duration_seconds"],
  };
  const accepted = aliases[semantic] ?? [semantic.toLowerCase()];
  return model?.parameters?.find((parameter) => {
    const names = [parameter.semanticKey, parameter.key]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.toLowerCase());
    const label = parameter.label.toLowerCase();
    const labelMatches = semantic === "duration"
      ? label.includes("duration") || label.includes("时长")
      : semantic === "aspectRatio"
        ? label.includes("ratio") || label.includes("比例")
        : semantic === "resolution"
          ? label.includes("resolution") || label.includes("分辨率") || label.includes("清晰度")
          : false;
    return names.some((name) => accepted.includes(name)) || labelMatches;
  });
}

function parameterIdentity(parameter: ModelParameter) {
  return (parameter.semanticKey ?? parameter.key).toLowerCase();
}

function workflowGenerationParameters(model: Model | undefined) {
  return (model?.parameters ?? []).filter((parameter) => {
    if (parameter.type === "assets") return false;
    const identity = parameterIdentity(parameter);
    return identity !== "prompt" && parameter.key.toLowerCase() !== "prompt";
  });
}

function parameterUnit(parameter: ModelParameter) {
  const identity = parameterIdentity(parameter);
  const label = parameter.label.toLowerCase();
  if (identity.includes("duration") || label.includes("时长")) return "秒";
  if (identity === "fps" || label.includes("帧率")) return "fps";
  if (identity === "width" || identity === "height" || label.includes("宽度") || label.includes("高度")) return "px";
  if (identity === "count" || label.includes("数量")) return "张";
  return "";
}

function formatParameterValue(parameter: ModelParameter, value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  const unit = parameterUnit(parameter);
  return `${String(value)}${unit ? ` ${unit}` : ""}`;
}

function RatioIcon({ value }: { value: string }) {
  const match = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(value);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  const scale = 14 / Math.max(width, height);
  return <i className="drama-parameter-ratio-icon" style={{ width: width * scale, height: height * scale }} />;
}

function WorkflowParameterControl({
  parameter,
  value,
  disabled,
  compact = false,
  onChange,
  onCommit,
}: {
  parameter: ModelParameter;
  value: unknown;
  disabled: boolean;
  compact?: boolean;
  onChange: (value: unknown, commit: boolean) => void;
  onCommit: (value: unknown) => void;
}) {
  const current = value ?? parameter.default;
  const optionEntries = (parameter.options ?? []).map((option) => ({
    raw: option,
    value: String(option),
    label: formatParameterValue(parameter, option) || String(option),
  }));
  const numericChoices = parameter.type === "integer" && parameter.min !== undefined && parameter.max !== undefined
    && parameter.max >= parameter.min && parameter.max - parameter.min <= 8
    ? Array.from({ length: parameter.max - parameter.min + 1 }, (_, index) => parameter.min! + index)
    : [];

  if (parameter.derived) {
    return (
      <div className="drama-workflow-parameter-derived">
        <output>自动</output>
        <small>{parameterUnit(parameter) || "工作流计算"}</small>
      </div>
    );
  }

  if (optionEntries.length && optionEntries.length <= 8 && optionEntries.every((option) => option.label.length <= 12)) {
    return (
      <div className={`drama-workflow-parameter-segmented${compact ? " is-compact" : ""}`} role="group" aria-label={parameter.label}>
        {optionEntries.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={String(current ?? "") === option.value}
            disabled={disabled}
            onClick={() => onChange(option.raw, true)}
          >
            <RatioIcon value={option.value} />
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    );
  }

  if (optionEntries.length) {
    return (
      <MivoSelect
        menuClassName="drama-canvas-select-menu"
        className={compact ? "is-compact" : ""}
        ariaLabel={parameter.label}
        value={String(current ?? "")}
        options={optionEntries.map((option) => ({ value: option.value, label: option.label }))}
        disabled={disabled}
        onChange={(next) => onChange(optionEntries.find((option) => option.value === next)?.raw ?? next, true)}
      />
    );
  }

  if (parameter.type === "boolean") {
    return (
      <div className={`drama-workflow-parameter-segmented is-boolean${compact ? " is-compact" : ""}`} role="group" aria-label={parameter.label}>
        {[{ value: true, label: "开启" }, { value: false, label: "关闭" }].map((option) => (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={Boolean(current) === option.value}
            disabled={disabled}
            onClick={() => onChange(option.value, true)}
          >
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    );
  }

  if (numericChoices.length) {
    return (
      <div className={`drama-workflow-parameter-segmented is-numeric${compact ? " is-compact" : ""}`} role="group" aria-label={parameter.label}>
        {numericChoices.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={Number(current) === option}
            disabled={disabled}
            onClick={() => onChange(option, true)}
          >
            <span>{formatParameterValue(parameter, option)}</span>
          </button>
        ))}
      </div>
    );
  }

  if (parameter.type === "integer" || parameter.type === "number") {
    const numeric = Number(current ?? 0);
    const step = parameter.type === "integer" ? 1 : 0.1;
    const clamp = (next: number) => Math.min(parameter.max ?? Number.POSITIVE_INFINITY, Math.max(parameter.min ?? Number.NEGATIVE_INFINITY, next));
    return (
      <div className={`drama-workflow-parameter-stepper${compact ? " is-compact" : ""}`}>
        <button type="button" aria-label={`减小${parameter.label}`} disabled={disabled || numeric <= (parameter.min ?? Number.NEGATIVE_INFINITY)} onClick={() => onChange(clamp(numeric - step), true)}>-</button>
        <input
          aria-label={parameter.label}
          type="number"
          min={parameter.min}
          max={parameter.max}
          step={step}
          value={Number.isFinite(numeric) ? numeric : ""}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value === "" ? parameter.default ?? 0 : Number(event.target.value), false)}
          onBlur={() => onCommit(current)}
        />
        <button type="button" aria-label={`增大${parameter.label}`} disabled={disabled || numeric >= (parameter.max ?? Number.POSITIVE_INFINITY)} onClick={() => onChange(clamp(numeric + step), true)}>+</button>
        {parameterUnit(parameter) && <span>{parameterUnit(parameter)}</span>}
      </div>
    );
  }

  if (!compact && (parameterIdentity(parameter) === "negativeprompt" || parameter.label.includes("提示词"))) {
    return (
      <textarea
        aria-label={parameter.label}
        rows={3}
        value={String(current ?? "")}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value, false)}
        onBlur={() => onCommit(current)}
      />
    );
  }

  return (
    <input
      aria-label={parameter.label}
      value={String(current ?? "")}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value, false)}
      onBlur={() => onCommit(current)}
    />
  );
}

function semanticParameterValue(
  model: Model | undefined,
  semantic: string,
  values: Record<string, unknown>,
  fallback: unknown,
) {
  const parameter = semanticParameter(model, semantic);
  return parameter ? values[parameter.key] ?? parameter.default ?? fallback : fallback;
}

function parameterValue(parameter: ModelParameter | undefined, values: Record<string, unknown>) {
  if (!parameter) return undefined;
  return values[parameter.key] ?? parameter.default;
}

function nodeContent(
  node: CanvasNode,
  cards: Record<string, ProductionCard>,
): CardData {
  const production = cards[node.id];
  if (production) {
    return {
      title: production.stage.label,
      description: production.text ?? "",
      production,
    };
  }
  const data = node.data;
  return {
    title:
      typeof data?.title === "string"
        ? data.title
        : typeof data?.label === "string"
          ? data.label
          : "制作笔记",
    description:
      typeof data?.description === "string"
        ? data.description
        : typeof data?.prompt === "string"
          ? data.prompt
          : "",
    nodeData: data as CanvasNodeData | undefined,
  };
}

const FlowCard = memo(function FlowCard({ data }: NodeProps<GraphNode>) {
  const Icon = data.production?.stage.icon ?? FileText;
  const kind = data.nodeData?.kind;
  const modality = data.nodeData?.modality;
  const resultAssetIds = data.nodeData?.resultAssetIds ?? [];
  const selectedResultAssetId = resultAssetIds.includes(
    data.nodeData?.selectedResultAssetId ?? "",
  )
    ? data.nodeData?.selectedResultAssetId
    : resultAssetIds[0];
  const assetId = selectedResultAssetId ?? data.nodeData?.assetId;
  const media =
    data.production?.media ??
    (assetId && (modality === "image" || modality === "video" || modality === "audio")
      ? { assetId, kind: modality, title: data.title }
      : data.connectedMedia);
  const displayText = data.description.trim() || data.connectedText || "";
  const hasTextContent = modality === "text" && Boolean(displayText.trim());
  const hasDisplayContent = Boolean(media) || hasTextContent;
  return (
    <article className={`drama-graph-node ${kind ? `is-${kind}` : ""} ${modality ? `is-${modality}` : ""}`}>
      <header className="drama-graph-node-title">
        {kind === "generation" ? <WandSparkles size={15} /> : kind === "operation" ? <AudioLines size={15} /> : modality === "video" ? <Video size={15} /> : <Icon size={15} />}
        <strong>{data.title}</strong>
      </header>
      <div className={`drama-graph-card ${media ? "has-media" : ""}`}>
        <Handle id="input" type="target" position={Position.Left} />
        {media ? (
          <CardMedia media={media} />
        ) : kind === "display" && hasTextContent ? (
          <div className="drama-graph-card-copy"><p>{displayText}</p></div>
        ) : kind === "display" ? (
          <button
            type="button"
            className="drama-display-add-content nodrag nopan"
            disabled={!data.onAddDisplayContent}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              data.onAddDisplayContent?.();
            }}
          >
            <span><Plus size={22} strokeWidth={1.8} /></span>
            <strong>添加内容</strong>
          </button>
        ) : (
          <div className="drama-graph-card-copy">
            {data.nodeData?.status && data.nodeData.status !== "idle" ? (
              <span>{String(data.nodeData.status)}</span>
            ) : kind !== "generation" && data.description ? (
              <p>{data.description}</p>
            ) : (
              <>
                {modality === "video" ? <Video size={25} /> : modality === "audio" ? <AudioLines size={25} /> : <Icon size={25} strokeWidth={1.35} />}
                <span>{kind === "generation" ? "生成结果预览" : data.production?.stage.deliverable ?? data.nodeData?.operation ?? "配置节点"}</span>
              </>
            )}
          </div>
        )}
        {kind === "display" && hasDisplayContent && (
          <button
            type="button"
            className="drama-display-add-content-button nodrag nopan"
            aria-label="更换展示内容"
            title="更换内容"
            disabled={!data.onAddDisplayContent}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              data.onAddDisplayContent?.();
            }}
          ><Plus size={15} /></button>
        )}
        {kind === "display" && (
          <button
            type="button"
            className="drama-display-agent-reference nodrag nopan"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              data.onReferenceAgent?.();
            }}
          >引用到 Agent <ArrowUpRight size={13} /></button>
        )}
        <Handle id="output" type="source" position={Position.Right} />
      </div>
    </article>
  );
});

const DeletableEdge = memo(function DeletableEdge({
  id,
  data,
  selected,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerStart,
  markerEnd,
  interactionWidth,
  style,
}: EdgeProps<GraphEdge>) {
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerStart={markerStart}
        markerEnd={markerEnd}
        interactionWidth={interactionWidth}
        style={style}
      />
      {selected && data?.onDelete && (
        <EdgeLabelRenderer>
          <div
            className="drama-edge-delete nodrag nopan"
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            <button
              type="button"
              aria-label="删除连线"
              title="删除连线"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                data.onDelete();
              }}
            >
              <Trash2 size={13} />删除
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

function kindLabel(kind: CanvasCardKind) {
  return { display: "展示", generation: "生成", operation: "操作" }[kind];
}
const nodeTypes = { card: FlowCard };
const edgeTypes = { deletable: DeletableEdge };

const videoExtractActions = [
  { operation: "first_frame", label: "提取首帧", modality: "image" },
  { operation: "last_frame", label: "提取尾帧", modality: "image" },
  { operation: "audio", label: "提取音频", modality: "audio" },
  { operation: "head_3s", label: "提取开头 3 秒", modality: "video" },
  { operation: "tail_3s", label: "提取结尾 3 秒", modality: "video" },
] as const;

function assetUrl(media: CanvasMedia) {
  return backendResourceUrl(`/api/assets/${encodeURIComponent(media.assetId)}`);
}

function CardMedia({ media, thumbnail = false }: { media: CanvasMedia; thumbnail?: boolean }) {
  const src = assetUrl(media);
  return (
    <div className="drama-graph-media">
      {media.kind === "video" ? (
        <>
          <video
            className={thumbnail ? undefined : "nodrag nopan"}
            src={src}
            controls={!thumbnail}
            preload="metadata"
            playsInline
            aria-label={media.title}
            onClick={thumbnail ? undefined : (event) => event.stopPropagation()}
            onDoubleClick={thumbnail ? undefined : (event) => event.stopPropagation()}
          />
          {!thumbnail && <div className="drama-video-click-shield nopan" aria-hidden="true" />}
        </>
      ) : media.kind === "audio" ? (
        <audio src={src} controls preload="metadata" aria-label={media.title} />
      ) : (
        <img src={src} alt={media.title} loading="lazy" />
      )}
    </div>
  );
}

type Props = {
  projectId: string;
  snapshot: CanvasSnapshot;
  cards: Record<string, ProductionCard>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onContext: (context: CardData | null) => void;
  onCommit: (patch: LayoutPatch) => void;
  openPanel: "nodes" | "add" | null;
  onPanelChange: (panel: "nodes" | "add" | null) => void;
  unsaved: boolean;
  locked: boolean;
};

export function MivoDramaCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <DramaGraph {...props} />
    </ReactFlowProvider>
  );
}

function DramaGraph({
  projectId,
  snapshot,
  cards,
  selectedId,
  onSelect,
  onContext,
  onCommit,
  openPanel,
  onPanelChange,
  unsaved,
  locked,
}: Props) {
  const { theme } = useMivoTheme();
  const flow = useReactFlow<GraphNode, Edge>();
  const surfaceRef = useRef<HTMLElement>(null);
  const draggingNode = useRef(false);
  const [dimensions, setDimensions] = useState<{
    width: number;
    height: number;
  }>();
  const [positions, setPositions] = useState<
    Record<string, CanvasNode["position"]>
  >({});
  const [measuredDimensions, setMeasuredDimensions] = useState<
    Record<string, { width: number; height: number }>
  >({});
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenu | null>(null);
  const copiedNode = useRef<CanvasNode | null>(null);
  const suppressNextPaneClick = useRef(false);
  const [panning, setPanning] = useState(false);
  const [isNodeDragging, setIsNodeDragging] = useState(false);
  const [canvasPickingReference, setCanvasPickingReference] = useState(false);
  const [preview, setPreview] = useState<CanvasMedia>();
  const [displayPickerNodeId, setDisplayPickerNodeId] = useState<string | null>(null);
  const [displayPickerMode, setDisplayPickerMode] = useState<"actions" | "library">("actions");
  const [displayPickerAssets, setDisplayPickerAssets] = useState<LibraryAsset[]>([]);
  const [displayPickerLoading, setDisplayPickerLoading] = useState(false);
  const [displayPickerError, setDisplayPickerError] = useState("");
  const [displayPickerSearch, setDisplayPickerSearch] = useState("");
  const [displayPickerText, setDisplayPickerText] = useState("");
  const [displayPickerUploading, setDisplayPickerUploading] = useState(false);
  const [videoOperationBusy, setVideoOperationBusy] = useState(false);
  const [videoOperationError, setVideoOperationError] = useState("");
  const [models, setModels] = useState<Model[]>([]);
  useEffect(() => {
    let active = true;
    void loadModelCatalog().then(
      ({ models: loaded }) => { if (active) setModels(loaded); },
      () => { if (active) setModels([]); },
    );
    return () => { active = false; };
  }, []);
  const selectedNode = snapshot.nodes.find((node) => node.id === selectedId);
  const selected = selectedNode ? nodeContent(selectedNode, cards) : null;
  const currentViewport = useViewport();
  const selectedGenerationData = selected?.nodeData?.kind === "generation" ? selected.nodeData : undefined;
  const selectedResultIds = selectedGenerationData?.resultAssetIds ?? [];
  const selectedResultId = selectedResultIds.includes(selectedGenerationData?.selectedResultAssetId ?? "")
    ? selectedGenerationData?.selectedResultAssetId
    : selectedResultIds[0];
  const selectedResultKind = selectedGenerationData?.modality === "video" || selectedGenerationData?.modality === "audio"
    ? selectedGenerationData.modality
    : "image";
  const nodeData = useMemo(
    () => new Map(snapshot.nodes.map((node) => [node.id, nodeContent(node, cards)])),
    [snapshot.nodes, cards],
  );
  const nodes = useMemo<GraphNode[]>(
    () =>
      snapshot.nodes.map((node) => {
        const content = nodeData.get(node.id)!;
        const connectedContent = content.nodeData?.kind === "display"
          ? connectedDisplayContent(node.id, content.nodeData.modality ?? "image")
          : {};
        const data: CardData = {
          ...content,
          ...(connectedContent && "media" in connectedContent ? { connectedMedia: connectedContent.media } : {}),
          ...(connectedContent && "text" in connectedContent ? { connectedText: connectedContent.text } : {}),
          onAddDisplayContent: content.nodeData?.kind === "display"
            ? () => {
                setDisplayPickerNodeId(node.id);
                setDisplayPickerMode("actions");
                setDisplayPickerError("");
                setDisplayPickerText(String(content.nodeData?.description ?? ""));
              }
            : undefined,
          onReferenceAgent: content.nodeData?.kind === "display"
            ? () => onContext(content)
            : undefined,
        };
        return {
          id: node.id,
          type: "card",
          ariaLabel: nodeData.get(node.id)?.title,
          position: positions[node.id] ?? node.position,
          measured: measuredDimensions[node.id],
          selected: node.id === selectedId,
          className: canvasPickingReference && node.id !== selectedId && (() => {
            const sourceData = node.data as CanvasNodeData | undefined;
            const sourceTypes = sourceData?.outputModalities ?? (sourceData?.modality ? [sourceData.modality] : []);
            const targetData = selectedNode?.data as CanvasNodeData | undefined;
            const targetTypes = targetData?.inputModalities ?? [];
            return sourceTypes.some((type) => targetTypes.includes(type));
          })() ? "is-reference-source" : undefined,
          data,
        };
      }),
    [snapshot.nodes, snapshot.edges, cards, positions, measuredDimensions, selectedId, nodeData, canvasPickingReference, selectedNode, onContext],
  );
  const edges = useMemo(
    () =>
      snapshot.edges.map((edge) => ({
        ...edge,
        type: "deletable",
        selected: edgeId === edge.id,
        data: {
          onDelete: () => {
            if (locked) return;
            onCommit({
              edges: snapshot.edges.filter((item) => item.id !== edge.id),
            });
            setEdgeId(null);
          },
        },
      })),
    [snapshot.edges, edgeId, locked, onCommit],
  );
  const savedViewport = canvasViewportPreference(projectId);
  const storedViewport = snapshot.viewport as Partial<CanvasViewportPreference>;
  const { x, y, zoom, width, height } = savedViewport ?? storedViewport;
  const similarSize =
    dimensions &&
    (width && height
      ? Math.abs(dimensions.width / width - 1) < 0.22 &&
        Math.abs(dimensions.height / height - 1) < 0.22
      : dimensions.width >= 860);
  const viewport =
    similarSize && typeof x === "number" && typeof y === "number" && typeof zoom === "number"
      ? {
          x: x + (width ? (dimensions.width - width) / 2 : 0),
          y: y + (height ? (dimensions.height - height) / 2 : 0),
          zoom,
        }
      : undefined;
  const selectionPanelPosition = selectedNode && selected && (selectedNode.data as CanvasNodeData | undefined)?.kind !== "display" && !openPanel && !isNodeDragging && !draggingNode.current && dimensions
    ? (() => {
        const bounds = flow.getNodesBounds([selectedNode.id]);
        const screenPosition = flow.flowToScreenPosition({
          x: bounds.x,
          y: bounds.y + bounds.height + 12,
        });
        const surface = surfaceRef.current?.getBoundingClientRect();
        const panelWidth = Math.min(960, dimensions.width - 24);
        if (!surface) return undefined;
        const top = Math.max(8, screenPosition.y - surface.top);
        return {
          left: Math.min(
            Math.max(12, screenPosition.x - surface.left),
            dimensions.width - panelWidth - 12,
          ),
          top,
          width: panelWidth,
          maxHeight: Math.max(160, Math.min(520, dimensions.height * 0.58, dimensions.height - top - 70)),
        };
      })()
    : undefined;
  const resultHistoryPosition = selectedNode && selectedGenerationData && selectedResultIds.length > 0 && !openPanel && !isNodeDragging && !draggingNode.current && dimensions
    ? (() => {
        const bounds = flow.getNodesBounds([selectedNode.id]);
        const cardTopLeft = flow.flowToScreenPosition({ x: bounds.x, y: bounds.y });
        const cardRight = flow.flowToScreenPosition({ x: bounds.x + bounds.width, y: bounds.y });
        const previewTop = flow.flowToScreenPosition({ x: bounds.x, y: bounds.y + 24 });
        const surface = surfaceRef.current?.getBoundingClientRect();
        if (!surface) return undefined;
        const width = 56;
        const right = cardRight.x - surface.left + 10;
        const nodeLeft = cardTopLeft.x - surface.left;
        const left = right + width <= dimensions.width - 8
          ? right
          : Math.max(8, nodeLeft - width - 10);
        const previewHeight = bounds.width * (9 / 16) * currentViewport.zoom;
        const contentHeight = selectedResultIds.length * 56 + Math.max(0, selectedResultIds.length - 1) * 6;
        return {
          left,
          top: previewTop.y - surface.top,
          width,
          height: previewHeight,
          justifyContent: contentHeight <= previewHeight ? "center" : "flex-start",
        };
      })()
    : undefined;

  useEffect(() => {
    setPositions((current) => {
      const savedPositions = new Map(
        snapshot.nodes.map((node) => [node.id, node.position]),
      );
      const remaining = Object.fromEntries(
        Object.entries(current).filter(([id, position]) => {
          const saved = savedPositions.get(id);
          return saved && (Math.abs(saved.x - position.x) > 0.01 || Math.abs(saved.y - position.y) > 0.01);
        }),
      );
      return Object.keys(remaining).length === Object.keys(current).length
        ? current
        : remaining;
    });
  }, [snapshot.nodes]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        setDimensions((current) =>
          current && Math.abs(current.width - width) < 1 && Math.abs(current.height - height) < 1
            ? current
            : { width, height },
        );
      }
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);

  function select(id: string | null) {
    onSelect(id);
    setEdgeId(null);
  }

  function showContextMenu(
    event: Pick<MouseEvent, "preventDefault" | "clientX" | "clientY">,
    target: Pick<CanvasContextMenu, "nodeId" | "edgeId" | "connection"> = {},
  ) {
    event.preventDefault();
    const surface = surfaceRef.current?.getBoundingClientRect();
    if (!surface) return;
    const left = event.clientX - surface.left;
    const top = event.clientY - surface.top;
    setContextMenu({
      ...target,
      left: Math.max(8, Math.min(left, surface.width - 216)),
      top: Math.max(8, Math.min(top, surface.height - 500)),
      flowPosition: flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
    });
  }

  function changePositions(changes: NodeChange<GraphNode>[]) {
    if (locked) return;
    if (changes.some((change) => change.type === "position" && change.dragging)) {
      draggingNode.current = true;
    }
    const moving: Record<string, CanvasNode["position"]> = {};
    const moved: Record<string, CanvasNode["position"]> = {};
    const measured: Record<string, { width: number; height: number }> = {};
    for (const change of changes) {
      if (change.type === "select" && change.selected) select(change.id);
      if (change.type === "dimensions" && change.dimensions) {
        measured[change.id] = change.dimensions;
      }
      if (change.type !== "position" || !change.position) continue;
      if (change.dragging === false) draggingNode.current = false;
      (change.dragging ? moving : moved)[change.id] = change.position;
    }
    if (Object.keys(moving).length)
      setPositions((current) => ({ ...current, ...moving }));
    if (Object.keys(measured).length)
      setMeasuredDimensions((current) => ({ ...current, ...measured }));
    if (Object.keys(moved).length) {
      setPositions((current) => ({ ...current, ...moved }));
    }
  }

  function connect(connection: Connection) {
    if (locked || connection.source === connection.target) return false;
    if (snapshot.edges.some((edge) => edge.source === connection.source && edge.target === connection.target)) return false;
    const source = snapshot.nodes.find((node) => node.id === connection.source);
    const target = snapshot.nodes.find((node) => node.id === connection.target);
    const sourceData = source?.data as CanvasNodeData | undefined;
    const targetData = target?.data as CanvasNodeData | undefined;
    const sourceModalities = sourceData?.outputModalities ?? [];
    const targetModalities = targetData?.inputModalities ?? [];
    if (sourceModalities.length && targetModalities.length &&
      !sourceModalities.some((modality) => targetModalities.includes(modality))) return false;
    const next = addEdge(
      { ...connection, sourceHandle: "output", targetHandle: "input", id: crypto.randomUUID() },
      snapshot.edges,
    );
    if (next.length !== snapshot.edges.length) onCommit({ edges: next });
    return next.length !== snapshot.edges.length;
  }

  function addCard(kind: CanvasCardKind, modality: CanvasModality) {
    const bounds = flow.getNodesBounds(nodes);
    const position = {
      x: selectedNode ? selectedNode.position.x : bounds.x || 0,
      y: Math.max(0, bounds.y + bounds.height) + 56,
    };
    addCardAt(kind, modality, position);
  }

  function addCardAt(
    kind: CanvasCardKind,
    modality: CanvasModality,
    position: CanvasNode["position"],
    connection?: ConnectionDraft,
  ) {
    const node = createCanvasNode(kind, modality, position);
    const edges = connection
      ? addEdge(
          connection.handleType === "source"
            ? { id: crypto.randomUUID(), source: connection.nodeId, target: node.id, sourceHandle: "output", targetHandle: "input" }
            : { id: crypto.randomUUID(), source: node.id, target: connection.nodeId, sourceHandle: "output", targetHandle: "input" },
          snapshot.edges,
        )
      : snapshot.edges;
    onCommit({ nodes: [...snapshot.nodes, node], ...(connection ? { edges } : {}) });
    select(node.id);
    setContextMenu(null);
    onPanelChange(null);
    void flow.setCenter(position.x + 170, position.y + 108, {
      zoom: flow.getViewport().zoom,
      duration: 200,
    });
  }

  function addNoteAt(position: CanvasNode["position"]) {
    const note: CanvasNode = {
      id: crypto.randomUUID(),
      position,
      type: "note",
      data: { title: "制作笔记", description: "" },
    };
    onCommit({ nodes: [...snapshot.nodes, note] });
    select(note.id);
    setContextMenu(null);
    onPanelChange(null);
    void flow.setCenter(position.x + 170, position.y + 108, {
      zoom: flow.getViewport().zoom,
      duration: 200,
    });
  }

  function addNote() {
    const bounds = flow.getNodesBounds(nodes);
    addNoteAt({
      x: selectedNode ? selectedNode.position.x : bounds.x || 0,
      y: Math.max(0, bounds.y + bounds.height) + 56,
    });
  }

  function duplicateNode(node: CanvasNode, position = { x: node.position.x + 40, y: node.position.y + 40 }) {
    const duplicate: CanvasNode = {
      ...node,
      id: crypto.randomUUID(),
      position,
      data: node.data ? structuredClone(node.data) : undefined,
    };
    onCommit({ nodes: [...snapshot.nodes, duplicate] });
    select(duplicate.id);
    setContextMenu(null);
    onPanelChange(null);
  }

  function deleteSelection() {
    if (locked) return;
    if (edgeId) {
      onCommit({ edges: snapshot.edges.filter((edge) => edge.id !== edgeId) });
      setEdgeId(null);
      setContextMenu(null);
      return;
    }
    if (!selectedId) return;
    onSelect(null);
    setContextMenu(null);
    onCommit({
      nodes: snapshot.nodes.filter((node) => node.id !== selectedId),
      edges: snapshot.edges.filter(
        ({ source, target }) => source !== selectedId && target !== selectedId,
      ),
    });
  }

  function addContextCard(option: (typeof canvasCardOptions)[number]) {
    if (!contextMenu) return;
    const position = contextMenu.connection
      ? { x: contextMenu.flowPosition.x - 170, y: contextMenu.flowPosition.y - 108 }
      : contextMenu.flowPosition;
    addCardAt(option.kind, option.modality, position, contextMenu.connection);
  }

  function nodeMedia(node: CanvasNode): CanvasMedia | undefined {
    const productionMedia = cards[node.id]?.media;
    if (productionMedia) return productionMedia;
    const data = node.data as CanvasNodeData | undefined;
    const resultIds = data?.resultAssetIds ?? [];
    const assetId = resultIds.includes(data?.selectedResultAssetId ?? "")
      ? data?.selectedResultAssetId
      : resultIds[0] ?? data?.assetId;
    const modality = data?.modality;
    if (!assetId || (modality !== "image" && modality !== "video" && modality !== "audio")) return undefined;
    return { assetId, kind: modality, title: String(data?.title ?? "画布素材") };
  }

  function connectedDisplayContent(nodeId: string, modality: CanvasModality) {
    const incomingEdges = snapshot.edges.filter((edge) => edge.target === nodeId);
    for (const edge of incomingEdges) {
      const source = snapshot.nodes.find((node) => node.id === edge.source);
      if (!source) continue;
      const sourceData = source.data as CanvasNodeData | undefined;
      const sourceModalities = sourceData?.outputModalities ?? (sourceData?.modality ? [sourceData.modality] : []);
      const media = nodeMedia(source);
      if (media?.kind === modality) return { media };
      if (sourceModalities.includes(modality) && modality === "text" && sourceData?.description?.trim()) {
        return { text: sourceData.description.trim() };
      }
    }
    return {};
  }

  async function extractVideoResult(operation: (typeof videoExtractActions)[number]) {
    if (!contextMenu?.nodeId || locked || videoOperationBusy) return;
    const source = snapshot.nodes.find((node) => node.id === contextMenu.nodeId);
    const sourceMedia = source && nodeMedia(source);
    if (!source || sourceMedia?.kind !== "video") return;
    setVideoOperationBusy(true);
    setVideoOperationError("");
    try {
      const result = await requireJson<{
        assetId?: string;
        type?: CanvasModality;
        title?: string;
        detail?: string;
      }>(await apiFetch("/api/media/processing/extract-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoAssetId: sourceMedia.assetId, operation: operation.operation }),
      }));
      if (!result.assetId || result.type !== operation.modality) {
        throw new Error(result.detail ?? "视频处理未返回有效素材");
      }
      const modality = operation.modality as CanvasModality;
      const position = {
        x: source.position.x + 430,
        y: source.position.y + snapshot.edges.filter((edge) => edge.source === source.id).length * 250,
      };
      const resultNode = createCanvasNode("display", modality, position);
      resultNode.data = {
        ...resultNode.data,
        title: result.title ?? operation.label,
        inputModalities: ["video"],
        outputModalities: [modality],
        assetId: result.assetId,
        sourceAssetId: sourceMedia.assetId,
        operation: `extract_video_${operation.operation}`,
      };
      onCommit({
        nodes: [...snapshot.nodes, resultNode],
        edges: [...snapshot.edges, {
          id: crypto.randomUUID(),
          source: source.id,
          target: resultNode.id,
          sourceHandle: "output",
          targetHandle: "input",
        }],
      });
      select(resultNode.id);
      setContextMenu(null);
      onPanelChange(null);
      void flow.setCenter(position.x + 170, position.y + 108, {
        zoom: flow.getViewport().zoom,
        duration: 220,
      });
    } catch (error) {
      setVideoOperationError(error instanceof Error ? error.message : "视频处理失败");
    } finally {
      setVideoOperationBusy(false);
    }
  }

  function autoAlignNodes() {
    if (locked || snapshot.nodes.length < 2) return;
    const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
    const incomingCount = new Map(snapshot.nodes.map((node) => [node.id, 0]));
    const outgoing = new Map(snapshot.nodes.map((node) => [node.id, [] as string[]]));
    for (const edge of snapshot.edges) {
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
      incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
      outgoing.get(edge.source)?.push(edge.target);
    }
    const levels = new Map(snapshot.nodes.map((node) => [node.id, 0]));
    const queue = snapshot.nodes.filter((node) => incomingCount.get(node.id) === 0).map((node) => node.id);
    const processed = new Set<string>();
    while (queue.length) {
      const nodeId = queue.shift()!;
      processed.add(nodeId);
      for (const targetId of outgoing.get(nodeId) ?? []) {
        levels.set(targetId, Math.max(levels.get(targetId) ?? 0, (levels.get(nodeId) ?? 0) + 1));
        const remaining = (incomingCount.get(targetId) ?? 1) - 1;
        incomingCount.set(targetId, remaining);
        if (remaining === 0) queue.push(targetId);
      }
    }
    const unresolvedLevel = Math.max(0, ...levels.values()) + 1;
    for (const node of snapshot.nodes) {
      if (!processed.has(node.id)) levels.set(node.id, unresolvedLevel);
    }
    const columns = new Map<number, CanvasNode[]>();
    for (const node of snapshot.nodes) {
      const level = levels.get(node.id) ?? 0;
      columns.set(level, [...(columns.get(level) ?? []), node]);
    }
    const nextPositions = new Map<string, CanvasNode["position"]>();
    for (const [level, column] of columns) {
      column.sort((left, right) => left.position.y - right.position.y || left.id.localeCompare(right.id));
      column.forEach((node, index) => nextPositions.set(node.id, { x: level * 470, y: index * 270 }));
    }
    onCommit({
      nodes: snapshot.nodes.map((node) => ({ ...node, position: nextPositions.get(node.id)! })),
    });
    setPositions(Object.fromEntries(nextPositions));
    setContextMenu(null);
    window.requestAnimationFrame(() => {
      void flow.fitView({ ...fitOptions, duration: 220 });
    });
  }

  function connectionOptions(connection: ConnectionDraft) {
    const sourceNode = snapshot.nodes.find((node) => node.id === connection.nodeId);
    const sourceData = sourceNode?.data as CanvasNodeData | undefined;
    const sourceModalities = connection.handleType === "source"
      ? sourceData?.outputModalities ?? (sourceData?.modality ? [sourceData.modality] : [])
      : sourceData?.inputModalities ?? [];
    return canvasCardOptions.filter((option) => {
      const candidate = createCanvasNode(option.kind, option.modality, { x: 0, y: 0 }).data as CanvasNodeData;
      const candidateModalities = connection.handleType === "source"
        ? candidate.inputModalities ?? []
        : candidate.outputModalities ?? (candidate.modality ? [candidate.modality] : []);
      return candidateModalities.length > 0 && (
        !sourceModalities.length ||
        sourceModalities.some((item) => candidateModalities.includes(item))
      );
    });
  }

  function updateNodeData(data: CanvasNodeData, removedReference?: PromptReference) {
    if (locked || !selectedNode) return;
    const next = { ...selectedNode, data };
    const removedEdgeIds = new Set(removedReference
      ? connectedAssets(selectedNode.id, removedReference.modality)
        .filter((item) => item.assetId === removedReference.assetId)
        .map((item) => item.edgeId)
      : []);
    onCommit({
      nodes: snapshot.nodes.map((node) => (node.id === next.id ? next : node)),
      ...(removedReference ? { edges: snapshot.edges.filter((edge) => !removedEdgeIds.has(edge.id)) } : {}),
    });
  }

  const displayPickerNode = snapshot.nodes.find((node) => node.id === displayPickerNodeId);
  const displayPickerData = displayPickerNode?.data as CanvasNodeData | undefined;
  const displayPickerModality = displayPickerData?.modality ?? "image";
  const visibleDisplayAssets = displayPickerAssets.filter((asset) => {
    if (asset.type !== displayPickerModality) return false;
    const searchText = `${asset.id} ${String(asset.metadata.originalFilename ?? "")} ${String(asset.metadata.name ?? "")} ${String(asset.metadata.filename ?? "")}`.toLowerCase();
    return searchText.includes(displayPickerSearch.trim().toLowerCase());
  });

  function saveDisplayContent(patch: Partial<CanvasNodeData>) {
    if (locked || !displayPickerNodeId) return;
    const target = snapshot.nodes.find((node) => node.id === displayPickerNodeId);
    if (!target) return;
    onCommit({
      nodes: snapshot.nodes.map((node) => node.id === displayPickerNodeId
        ? { ...node, data: { ...node.data, resultAssetIds: [], selectedResultAssetId: "", ...patch } }
        : node),
    });
    setDisplayPickerNodeId(null);
    setDisplayPickerMode("actions");
  }

  async function showDisplayLibrary() {
    setDisplayPickerMode("library");
    setDisplayPickerSearch("");
    setDisplayPickerError("");
    if (displayPickerAssets.length || displayPickerLoading) return;
    setDisplayPickerLoading(true);
    try {
      const result = await loadAssets();
      setDisplayPickerAssets(result.assets);
    } catch (error) {
      setDisplayPickerError(error instanceof Error ? error.message : "素材库加载失败");
    } finally {
      setDisplayPickerLoading(false);
    }
  }

  async function uploadDisplayContent(files: FileList | null) {
    if (!files?.length || !displayPickerData || displayPickerModality === "text") return;
    const matchingFiles = Array.from(files).filter((file) => file.type.startsWith(`${displayPickerModality}/`));
    if (!matchingFiles.length || matchingFiles.length !== files.length) {
      setDisplayPickerError(`请选择${modalityTitle(displayPickerModality)}文件`);
      return;
    }
    setDisplayPickerUploading(true);
    setDisplayPickerError("");
    try {
      const result = await uploadAssets(matchingFiles);
      const assetId = result.assetIds[0];
      if (!assetId) throw new Error("上传完成但没有返回素材 ID");
      saveDisplayContent({ assetId, description: "" });
      void loadAssets().then(({ assets }) => setDisplayPickerAssets(assets)).catch(() => undefined);
    } catch (error) {
      setDisplayPickerError(error instanceof Error ? error.message : "素材上传失败");
    } finally {
      setDisplayPickerUploading(false);
    }
  }

  function connectedAssets(nodeId: string, modality: CanvasModality) {
    return snapshot.edges
      .filter((edge) => edge.target === nodeId)
      .flatMap((edge) => {
        const node = snapshot.nodes.find((node) => node.id === edge.source);
        const data = node?.data as CanvasNodeData | undefined;
        if (!(data?.outputModalities ?? (data?.modality ? [data.modality] : [])).includes(modality)) return [];
        const assetIds = data?.resultAssetIds?.length
          ? data.kind === "generation"
            ? [data.selectedResultAssetId && data.resultAssetIds.includes(data.selectedResultAssetId)
              ? data.selectedResultAssetId
              : data.resultAssetIds[0]]
            : data.resultAssetIds
          : data?.assetId ? [data.assetId] : [];
        return assetIds.map((assetId) => ({ assetId, edgeId: edge.id }));
      });
  }

  function connectedAssetIds(nodeId: string, modality: CanvasModality) {
    return connectedAssets(nodeId, modality).map((item) => item.assetId);
  }

  function updateNote(title: string, description: string) {
    if (locked || !selectedNode) return;
    const next = {
      ...selectedNode,
      data: { ...selectedNode.data, title, description },
    };
    onCommit({
      nodes: snapshot.nodes.map((node) => (node.id === next.id ? next : node)),
    });
  }

  useEffect(() => {
    const handleCanvasShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable ||
        target.closest("input, textarea, select, [contenteditable='true'], [role='textbox'], [role='dialog']")
      )) return;
      if (target instanceof HTMLElement && target !== document.body && !target.closest(".drama-editor")) return;

      const key = event.key.toLowerCase();
      const modifier = event.metaKey || event.ctrlKey;
      if (event.key === "Escape") {
        if (contextMenu || selectedId || edgeId || openPanel) {
          event.preventDefault();
          setContextMenu(null);
          select(null);
          onPanelChange(null);
        }
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && (selectedId || edgeId)) {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (modifier && key === "c" && selectedNode) {
        copiedNode.current = structuredClone(selectedNode);
        event.preventDefault();
        return;
      }
      if (modifier && (key === "v" || key === "d") && !locked) {
        const source = key === "d" ? selectedNode : copiedNode.current;
        if (!source) return;
        event.preventDefault();
        duplicateNode(source, {
          x: (selectedNode?.position.x ?? source.position.x) + 40,
          y: (selectedNode?.position.y ?? source.position.y) + 40,
        });
        return;
      }
      if (key === "f") {
        event.preventDefault();
        void changeView("fit");
        return;
      }
      if (event.shiftKey && key === "l") {
        event.preventDefault();
        autoAlignNodes();
        return;
      }
      if (event.key === "+" || (event.key === "=" && event.shiftKey)) {
        event.preventDefault();
        void changeView("in");
        return;
      }
      if (event.key === "-") {
        event.preventDefault();
        void changeView("out");
        return;
      }
      if (modifier && event.shiftKey && key === "a") {
        event.preventDefault();
        setContextMenu(null);
        onPanelChange("add");
      }
    };
    window.addEventListener("keydown", handleCanvasShortcut);
    return () => window.removeEventListener("keydown", handleCanvasShortcut);
  }, [contextMenu, selectedId, edgeId, selectedNode, locked, openPanel, snapshot.nodes, snapshot.edges]);

  function focusNode(node: CanvasNode) {
    select(node.id);
    onPanelChange(null);
    void flow.fitView({
      nodes: [{ id: node.id }],
      duration: 200,
      maxZoom: 1.05,
    });
  }

  async function changeView(action: "in" | "out" | "fit") {
    if (action === "in") await flow.zoomIn({ duration: 160 });
    if (action === "out") await flow.zoomOut({ duration: 160 });
    if (action === "fit") await flow.fitView({ ...fitOptions, duration: 200 });
    persistViewport(flow.getViewport());
  }

  function persistViewport(view: Viewport) {
    const width = surfaceRef.current?.clientWidth;
    const height = surfaceRef.current?.clientHeight;
    if (!width || !height || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        `mivo:drama-canvas-viewport:${projectId}`,
        JSON.stringify({ ...view, width, height }),
      );
    } catch {
      // Viewport persistence is best-effort and must not block canvas interaction.
    }
  }

  const contextNode = contextMenu?.nodeId
    ? snapshot.nodes.find((node) => node.id === contextMenu.nodeId)
    : undefined;
  const contextMedia = contextNode ? nodeMedia(contextNode) : undefined;

  return (
    <section ref={surfaceRef} className="drama-graph" aria-label="项目画布">
      {dimensions && (
        <>
        <ReactFlow<GraphNode, Edge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          colorMode={theme}
          minZoom={0.18}
          maxZoom={4}
          defaultViewport={viewport}
          fitView={!viewport}
          fitViewOptions={fitOptions}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={!locked && !panning}
          nodesConnectable={!locked && !panning}
          connectionMode={ConnectionMode.Loose}
          defaultEdgeOptions={{ interactionWidth: 18 }}
          deleteKeyCode={null}
          multiSelectionKeyCode={null}
          selectionKeyCode={null}
          onNodesChange={changePositions}
          onConnect={connect}
          onConnectEnd={(event, connectionState) => {
            if (locked || connectionState.toNode || !connectionState.fromNode || !connectionState.fromHandle) return;
            const point = event instanceof MouseEvent
              ? { x: event.clientX, y: event.clientY }
              : event.changedTouches.length
                ? { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY }
                : undefined;
            if (!point) return;
            suppressNextPaneClick.current = true;
            window.setTimeout(() => { suppressNextPaneClick.current = false; }, 0);
            showContextMenu(
              { clientX: point.x, clientY: point.y, preventDefault: () => undefined },
              {
                connection: {
                  nodeId: connectionState.fromNode.id,
                  handleType: connectionState.fromHandle.type,
                },
              },
            );
          }}
          onPaneContextMenu={(event) => {
            select(null);
            onPanelChange(null);
            showContextMenu(event);
          }}
          onNodeContextMenu={(event, node) => {
            select(node.id);
            setContextMenu(null);
            onPanelChange(null);
            showContextMenu(event, { nodeId: node.id });
          }}
          onEdgeContextMenu={(event, edge) => {
            onSelect(null);
            setEdgeId(edge.id);
            onPanelChange(null);
            showContextMenu(event, { edgeId: edge.id });
          }}
          onNodeDragStart={() => {
            setContextMenu(null);
            draggingNode.current = true;
            setIsNodeDragging(true);
          }}
          onNodeDragStop={(_, node) => {
            draggingNode.current = false;
            setIsNodeDragging(false);
            const currentNode = flow.getNode(node.id);
            const position = currentNode?.position ?? node.position;
            setPositions((current) => ({ ...current, [node.id]: position }));
            onCommit({
              nodes: snapshot.nodes.map((item) =>
                item.id === node.id ? { ...item, position } : item,
              ),
            });
          }}
          onNodeClick={(_, node) => {
            if (canvasPickingReference && node.id !== selectedId) {
              const connected = connect({ source: node.id, target: selectedId ?? "", sourceHandle: "output", targetHandle: "input" });
              if (connected) setCanvasPickingReference(false);
              return;
            }
            select(node.id);
            onPanelChange(null);
          }}
          onNodeDoubleClick={(_, node) => {
            if (node.data.production?.media)
              setPreview(node.data.production.media);
          }}
          onEdgeClick={(_, edge) => {
            onSelect(null);
            setEdgeId(edge.id);
            setContextMenu(null);
            onPanelChange(null);
          }}
          onPaneClick={() => {
            if (suppressNextPaneClick.current) {
              suppressNextPaneClick.current = false;
              return;
            }
            select(null);
            setContextMenu(null);
            onPanelChange(null);
          }}
          onMoveEnd={(event, viewport) => {
            if (event) persistViewport(viewport);
          }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={18}
            size={1}
            color={theme === "light" ? "#c9cbc6" : "#3a3c40"}
          />
          {openPanel && (
            <Panel position="top-left" className="drama-graph-panel">
              <strong>{openPanel === "nodes" ? "节点列表" : "添加节点"}</strong>
              {openPanel === "add" ? (
                <div className="drama-graph-add-groups">
                  <strong>展示</strong>
                  {(["text", "image", "video", "audio"] as CanvasModality[]).map((modality) => (
                    <button key={`display-${modality}`} type="button" onClick={() => addCard("display", modality)} disabled={locked}>
                      {modalityTitle(modality)}
                    </button>
                  ))}
                  <strong>生成</strong>
                  {(["text", "image", "video", "audio"] as CanvasModality[]).map((modality) => (
                    <button key={`generation-${modality}`} type="button" onClick={() => addCard("generation", modality)} disabled={locked}>
                      生成{modalityTitle(modality)}
                    </button>
                  ))}
                  <strong>操作</strong>
                  <button type="button" onClick={() => addCard("operation", "audio")} disabled={locked}>提取音频</button>
                  <button type="button" onClick={() => addCard("operation", "video")} disabled={locked}>视频超分</button>
                  <button type="button" onClick={() => addCard("operation", "text")} disabled={locked}>语音转文字</button>
                  <button type="button" onClick={addNote} disabled={locked}>
                    <FileText size={15} /> 制作笔记 <Plus size={14} />
                  </button>
                </div>
              ) : (
                <ul>
                  {snapshot.nodes.map((node) => (
                    <li key={node.id}>
                      <button type="button" onClick={() => focusNode(node)}>
                        {nodeContent(node, cards).title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </ReactFlow>
        <div className="drama-graph-controls">
          <button
            type="button"
            aria-label="选择模式"
            aria-pressed={!panning}
            onClick={() => setPanning(false)}
          >
            <MousePointer2 />
          </button>
          <button
            type="button"
            aria-label="平移模式"
            aria-pressed={panning}
            onClick={() => setPanning(true)}
          >
            <Hand />
          </button>
          <button
            type="button"
            aria-label="适合画布"
            title="适合画布"
            onClick={() => void changeView("fit")}
          >
            <Focus />
          </button>
          <span />
          <button type="button" aria-label="缩小" onClick={() => void changeView("out")}>
            <Minus />
          </button>
          <ZoomLabel />
          <button type="button" aria-label="放大" onClick={() => void changeView("in")}>
            <Plus />
          </button>
        </div>
        {contextMenu && (
          <div
            className="drama-canvas-context-menu"
            role="menu"
            aria-label={contextMenu.connection ? "创建并连接节点" : contextMenu.nodeId ? "节点操作" : contextMenu.edgeId ? "连线操作" : "画布操作"}
            style={{ left: contextMenu.left, top: contextMenu.top }}
            onMouseDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
          >
            {contextMenu.nodeId ? (
              <>
                <strong>节点操作</strong>
                {(snapshot.nodes.find((item) => item.id === contextMenu.nodeId)?.data as CanvasNodeData | undefined)?.kind === "display" ? (
                  <button type="button" role="menuitem" onClick={() => {
                    setDisplayPickerNodeId(contextMenu.nodeId ?? null);
                    setDisplayPickerMode("actions");
                    setContextMenu(null);
                  }}>添加展示内容</button>
                ) : <button type="button" role="menuitem" onClick={() => {
                  const node = snapshot.nodes.find((item) => item.id === contextMenu.nodeId);
                  if (node) focusNode(node);
                  setContextMenu(null);
                }}>查看参数</button>}
                {contextMedia && (
                  <button type="button" role="menuitem" onClick={() => {
                    setPreview(contextMedia);
                    setContextMenu(null);
                  }}>查看素材</button>
                )}
                {contextMedia?.kind === "video" && (
                  <>
                    <div className="drama-canvas-context-menu-divider" />
                    <strong>视频提取</strong>
                    {videoExtractActions.map((action) => (
                      <button
                        key={action.operation}
                        type="button"
                        role="menuitem"
                        disabled={locked || videoOperationBusy}
                        onClick={() => void extractVideoResult(action)}
                      >{videoOperationBusy ? "处理中…" : action.label}</button>
                    ))}
                    {videoOperationError && <p role="alert">{videoOperationError}</p>}
                  </>
                )}
                <button type="button" role="menuitem" onClick={() => {
                  const node = snapshot.nodes.find((item) => item.id === contextMenu.nodeId);
                  if (node) focusNode(node);
                  setContextMenu(null);
                }}>定位节点</button>
                <button type="button" role="menuitem" disabled={locked} onClick={() => {
                  const node = snapshot.nodes.find((item) => item.id === contextMenu.nodeId);
                  if (node) duplicateNode(node);
                }}>复制节点 <kbd>Ctrl/⌘ D</kbd></button>
                <button type="button" role="menuitem" disabled={locked} className="is-danger" onClick={deleteSelection}>删除节点 <kbd>Del</kbd></button>
              </>
            ) : contextMenu.edgeId ? (
              <>
                <strong>连线操作</strong>
                <button type="button" role="menuitem" disabled={locked} className="is-danger" onClick={() => {
                  onCommit({ edges: snapshot.edges.filter((edge) => edge.id !== contextMenu.edgeId) });
                  setEdgeId(null);
                  setContextMenu(null);
                }}>删除连线 <kbd>Del</kbd></button>
              </>
            ) : (
              <>
                <strong>{contextMenu.connection ? "创建并连接节点" : "添加节点"}</strong>
                {canvasCardOptions
                  .filter((option) => !contextMenu.connection || connectionOptions(contextMenu.connection).some((item) => item.kind === option.kind && item.modality === option.modality))
                  .map((option) => (
                    <button key={`${option.kind}-${option.modality}`} type="button" role="menuitem" disabled={locked} onClick={() => addContextCard(option)}>
                      {option.label}
                    </button>
                  ))}
                {!contextMenu.connection && (
                  <>
                    <div className="drama-canvas-context-menu-divider" />
                    <button type="button" role="menuitem" disabled={locked} onClick={() => addNoteAt({ x: contextMenu.flowPosition.x - 170, y: contextMenu.flowPosition.y - 108 })}>制作笔记</button>
                    <button type="button" role="menuitem" onClick={() => {
                      setContextMenu(null);
                      void changeView("fit");
                    }}>适合画布 <kbd>F</kbd></button>
                    <button type="button" role="menuitem" disabled={locked || snapshot.nodes.length < 2} onClick={autoAlignNodes}>自动对齐 <kbd>Shift+L</kbd></button>
                  </>
                )}
              </>
            )}
          </div>
        )}
        </>
      )}
      {selectionPanelPosition && selectedNode && selected && (
        <aside
          className="drama-graph-selection-card"
          style={selectionPanelPosition}
          data-zoom={currentViewport.zoom}
        >
          {selected.production ? (
            <>
              <strong>{selected.title}</strong>
              <span>{selected.production.caption}</span>
              <Link
                href={`/drama/production?project=${encodeURIComponent(projectId)}&stage=${selected.production.stage.id}`}
                onNavigate={(event) => {
                  if (unsaved) event.preventDefault();
                }}
                aria-disabled={unsaved}
              >
                打开制作面板 <ArrowUpRight size={14} />
              </Link>
              {selected.production.media && (
                <button
                  type="button"
                  onClick={() => setPreview(selected.production?.media)}
                >
                  <ImageIcon size={15} /> 预览素材
                </button>
              )}
            </>
          ) : selected.nodeData?.kind ? (
            <CanvasNodeEditor
              key={selectedNode.id}
              nodeId={selectedNode.id}
              data={selected.nodeData}
              models={models}
              locked={locked}
              connectedAssetIds={connectedAssetIds}
              onSave={updateNodeData}
              onContext={() => onContext(selected)}
              onPickFromCanvas={() => setCanvasPickingReference(true)}
            />
          ) : (
            <NoteEditor
              key={selectedNode.id}
              note={selected}
              locked={locked}
              onSave={updateNote}
            />
          )}
          {selected.nodeData?.kind !== "generation" && (
            <button type="button" className="drama-selection-agent-reference" onClick={() => onContext(selected)}>
              引用到 Agent <ArrowUpRight size={14} />
            </button>
          )}
        </aside>
      )}
      {resultHistoryPosition && selected && selectedGenerationData && (
        <aside
          className="drama-generation-history"
          aria-label="生成历史结果"
          style={resultHistoryPosition}
        >
          <div
            className="drama-generation-history-list"
            aria-label="选择要传递给下游的结果"
            style={{ justifyContent: resultHistoryPosition.justifyContent }}
            onWheel={(event) => {
              if (event.deltaY === 0 || event.deltaX !== 0) return;
              event.currentTarget.scrollTop += event.deltaY;
              event.preventDefault();
            }}
          >
            {selectedResultIds.map((assetId, index) => {
              const isSelected = assetId === selectedResultId;
              return (
                <button
                  type="button"
                  key={assetId}
                  className="drama-generation-history-item"
                  aria-label={`选择第 ${index + 1} 个生成结果`}
                  aria-pressed={isSelected}
                  onClick={() => updateNodeData({ ...selectedGenerationData, selectedResultAssetId: assetId })}
                >
                  <span className="drama-generation-history-thumbnail">
                    {selectedResultKind === "audio"
                      ? <AudioLines size={20} />
                      : <CardMedia media={{ assetId, kind: selectedResultKind, title: selected.title }} thumbnail />}
                  </span>
                  <span className="drama-generation-history-badge">
                    {isSelected ? <Check size={10} aria-hidden="true" /> : index + 1}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}
      {canvasPickingReference && (
        <div className="drama-canvas-pick-notice" role="status">
          点击兼容的画布素材卡片以连接到当前生成卡片
          <button type="button" onClick={() => setCanvasPickingReference(false)}>取消</button>
        </div>
      )}
      {displayPickerNodeId && displayPickerData && typeof document !== "undefined" && createPortal(
        <div className="drama-library-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setDisplayPickerNodeId(null);
        }} onKeyDown={(event) => {
          if (event.key === "Escape") setDisplayPickerNodeId(null);
        }}>
          <section className={`drama-library-modal drama-display-content-modal ${displayPickerMode === "actions" ? "is-actions" : ""}`} role="dialog" aria-modal="true" aria-label={`添加${modalityTitle(displayPickerModality)}内容`}>
            <header className="drama-library-modal-header">
              <div>
                <h2>添加{modalityTitle(displayPickerModality)}内容</h2>
                <span>内容会显示在画布卡片中，并传递给下游节点</span>
              </div>
              <button type="button" aria-label="关闭" onClick={() => setDisplayPickerNodeId(null)}><X size={18} /></button>
            </header>
            {displayPickerModality === "text" ? (
              <div className="drama-display-text-entry">
                <textarea
                  autoFocus
                  aria-label="展示文本内容"
                  placeholder="输入要展示的文本"
                  value={displayPickerText}
                  onChange={(event) => setDisplayPickerText(event.target.value)}
                />
              </div>
            ) : displayPickerMode === "actions" ? (
              <div className="drama-display-content-actions">
                <label className="drama-display-upload">
                  <Upload size={20} />
                  <strong>{displayPickerUploading ? "上传中…" : "本地上传"}</strong>
                  <span>选择{modalityTitle(displayPickerModality)}文件</span>
                  <input
                    type="file"
                    accept={`${displayPickerModality}/*`}
                    disabled={displayPickerUploading || locked}
                    onChange={(event) => void uploadDisplayContent(event.currentTarget.files)}
                  />
                </label>
                <button type="button" className="drama-display-library-entry" onClick={() => void showDisplayLibrary()}>
                  <ImageIcon size={20} />
                  <strong>从素材库选择</strong>
                  <span>选择已有的{modalityTitle(displayPickerModality)}素材</span>
                </button>
              </div>
            ) : (
              <>
                <div className="drama-library-toolbar">
                  <span className="drama-display-library-filter">{modalityTitle(displayPickerModality)}</span>
                  <label className="drama-library-search">
                    <Search size={15} />
                    <input aria-label="搜索素材" placeholder="搜索素材" value={displayPickerSearch} onChange={(event) => setDisplayPickerSearch(event.target.value)} />
                  </label>
                </div>
                {displayPickerError && <p role="alert" className="drama-library-error">{displayPickerError}</p>}
                <div className="drama-library-modal-content">
                  {displayPickerLoading ? <p className="drama-library-empty">正在加载素材…</p> : visibleDisplayAssets.length ? (
                    <div className="drama-library-modal-grid">
                      {visibleDisplayAssets.map((asset) => {
                        const title = String(asset.metadata.originalFilename ?? asset.metadata.name ?? asset.metadata.filename ?? asset.id.slice(0, 12));
                        return (
                          <button type="button" key={asset.id} className="drama-library-asset" title={title} onClick={() => saveDisplayContent({ assetId: asset.id, description: "" })}>
                            <div className="drama-library-asset-preview">
                              {asset.type === "image" ? <img src={backendResourceUrl(asset.url)} alt="" loading="lazy" /> : asset.type === "video" ? <video src={backendResourceUrl(asset.url)} muted preload="metadata" /> : <AudioLines size={26} />}
                              <span className="drama-library-asset-type">{modalityTitle(displayPickerModality)}</span>
                            </div>
                            <span className="drama-library-asset-title">{title}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : <p className="drama-library-empty">没有找到{modalityTitle(displayPickerModality)}素材</p>}
                </div>
              </>
            )}
            {displayPickerError && displayPickerMode === "actions" && <p role="alert" className="drama-library-error">{displayPickerError}</p>}
            <footer className="drama-library-modal-footer">
              <span>{displayPickerModality === "text" ? "文本将显示在卡片预览中" : displayPickerError || `仅展示${modalityTitle(displayPickerModality)}素材`}</span>
              <div>
                <button type="button" onClick={() => displayPickerMode === "library" ? setDisplayPickerMode("actions") : setDisplayPickerNodeId(null)}>{displayPickerMode === "library" ? "返回" : "取消"}</button>
                {displayPickerModality === "text" && <button type="button" className="is-primary" disabled={locked || !displayPickerText.trim()} onClick={() => saveDisplayContent({ description: displayPickerText.trim(), assetId: "" })}>保存内容</button>}
              </div>
            </footer>
          </section>
        </div>,
        document.body,
      )}
      {preview && (
        <MediaPreview media={preview} onClose={() => setPreview(undefined)} />
      )}
    </section>
  );
}

function ZoomLabel() {
  return (
    <output aria-label="画布缩放">
      {Math.round(useViewport().zoom * 100)}%
    </output>
  );
}

function modalityTitle(modality: CanvasModality) {
  return { text: "文本", image: "图片", video: "视频", audio: "语音" }[modality];
}

function canvasViewportPreference(projectId: string): CanvasViewportPreference | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const stored = window.localStorage.getItem(`mivo:drama-canvas-viewport:${projectId}`);
    if (!stored) return undefined;
    const value = JSON.parse(stored) as Partial<CanvasViewportPreference>;
    if (
      typeof value.x !== "number" || !Number.isFinite(value.x) ||
      typeof value.y !== "number" || !Number.isFinite(value.y) ||
      typeof value.zoom !== "number" || !Number.isFinite(value.zoom)
    ) return undefined;
    return {
      x: value.x,
      y: value.y,
      zoom: value.zoom,
      ...(typeof value.width === "number" ? { width: value.width } : {}),
      ...(typeof value.height === "number" ? { height: value.height } : {}),
    };
  } catch {
    return undefined;
  }
}

function statusLabel(status: string) {
  return {
    idle: "等待生成",
    queued: "排队中",
    running: "生成中",
    succeeded: "已完成",
    failed: "生成失败",
  }[status] ?? status;
}

function CanvasNodeEditor({
  nodeId,
  data,
  models,
  locked,
  connectedAssetIds,
  onSave,
  onContext,
  onPickFromCanvas,
}: {
  nodeId: string;
  data: CanvasNodeData;
  models: Model[];
  locked: boolean;
  connectedAssetIds: (nodeId: string, modality: CanvasModality) => string[];
  onSave: (data: CanvasNodeData, removedReference?: PromptReference) => void;
  onContext: () => void;
  onPickFromCanvas: () => void;
}) {
  const [draft, setDraft] = useState<CanvasNodeData>(data);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetPickerMode, setAssetPickerMode] = useState<"actions" | "library">("actions");
  const [libraryAssets, setLibraryAssets] = useState<LibraryAsset[]>([]);
  const [assetLoading, setAssetLoading] = useState(false);
  const [assetError, setAssetError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [assetSearch, setAssetSearch] = useState("");
  const [assetFilter, setAssetFilter] = useState<CanvasModality | "all">("all");
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPosition, setSettingsPosition] = useState<{ left: number; top: number } | null>(null);
  const promptEditorRef = useRef<PromptEditorHandle>(null);
  const settingsTriggerRef = useRef<HTMLButtonElement>(null);
  const settingsPopoverRef = useRef<HTMLDivElement>(null);
  useEffect(() => setDraft(data), [data]);
  useEffect(() => {
    if (!settingsOpen) return;

    function updatePosition() {
      const trigger = settingsTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(340, window.innerWidth - 24);
      const popoverHeight = settingsPopoverRef.current?.offsetHeight ?? 250;
      const left = Math.min(Math.max(rect.right - width, 12), window.innerWidth - width - 12);
      const below = rect.bottom + 8;
      const top = below + popoverHeight > window.innerHeight - 12
        ? Math.max(12, rect.top - popoverHeight - 8)
        : below;
      setSettingsPosition((current) => current && current.left === left && current.top === top ? current : { left, top });
    }

    function closeOnOutside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof globalThis.Node)) return;
      if (settingsTriggerRef.current?.contains(target) || settingsPopoverRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest(".mv-select-menu")) return;
      setSettingsOpen(false);
    }

    function closeOnEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector(".mv-select-menu")) return;
      event.preventDefault();
      event.stopPropagation();
      setSettingsOpen(false);
    }

    updatePosition();
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [settingsOpen, settingsPosition]);
  const modality = draft.modality ?? "image";
  const taskInProgress = ["queued", "running"].includes(String(draft.status));
  const canResumeTask = taskInProgress && typeof draft.taskId === "string";
  const taskType = modality === "image" ? "image_generation" : modality === "video" ? "video_generation" : "audio_processing";
  const compatibleModels = models.filter((model) => model.capabilities.includes(taskType));
  const model = compatibleModels.find((item) => item.id === draft.modelId) ?? compatibleModels[0];
  const parameterDefaults = Object.fromEntries(
    (model?.parameters ?? [])
      .filter((parameter) => parameter.type !== "assets" && parameter.default !== undefined)
      .map((parameter) => [parameter.key, parameter.default]),
  );
  const parameters = {
    ...parameterDefaults,
    ...((draft.parameters ?? {}) as Record<string, unknown>),
  };
  const aspectParameter = semanticParameter(model, "aspectRatio");
  const resolutionParameter = semanticParameter(model, "resolution");
  const durationParameter: ModelParameter | undefined = semanticParameter(model, "duration") ?? (modality === "video" && model
    ? { key: "durationSeconds", label: "时长", type: "number" as const, required: false, min: 0.1 }
    : undefined);
  const generationParameters = workflowGenerationParameters(model);
  const workflowDurationParameter = semanticParameter(model, "duration");
  const primaryParameters = [aspectParameter, resolutionParameter, workflowDurationParameter]
    .filter((parameter): parameter is ModelParameter => Boolean(parameter))
    .filter((parameter) => parameter.required)
    .filter((parameter, index, items) => items.findIndex((item) => item.key === parameter.key) === index);
  const primaryKeys = new Set(primaryParameters.map((parameter) => parameter.key));
  const secondaryParameters = generationParameters.filter((parameter) => parameter.required && !parameter.derived && !primaryKeys.has(parameter.key));
  const compactSettingsSummary = primaryParameters
    .map((parameter) => formatParameterValue(parameter, parameters[parameter.key] ?? parameter.default))
    .filter(Boolean)
    .join(" · ");
  const incoming = (draft.inputModalities ?? []).flatMap((input) =>
    connectedAssetIds(nodeId, input).map((assetId) => ({ assetId, modality: input })),
  );
  const manualReferences = draft.referenceAssetIds ?? {};
  const manualIds = (draft.inputModalities ?? []).flatMap((input) =>
    (manualReferences[input] ?? []).map((assetId) => ({ assetId, modality: input })),
  );
  const promptReferences = collectPromptReferences(
    Object.fromEntries((draft.inputModalities ?? []).map((input) => [
      input, incoming.filter((item) => item.modality === input).map((item) => item.assetId),
    ])),
    Object.fromEntries((draft.inputModalities ?? []).map((input) => [input, manualReferences[input] ?? []])),
  );
  const references = referenceAssetGroups(promptReferences);
  const assetUrls = Object.fromEntries(libraryAssets.map((asset) => [asset.id, asset.url]));
  const promptParts = resolvePromptDocument(String(draft.prompt ?? ""), draft.promptDocument, promptReferences);
  const promptPatch = (parts: PromptPart[]) => {
    const text = serializePrompt(parts, promptReferences);
    return { prompt: text, promptDocument: { text, parts } };
  };
  const update = (patch: Partial<CanvasNodeData>) => setDraft((current) => ({ ...current, ...patch }));
  const save = (patch: Partial<CanvasNodeData> = {}) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    onSave(next);
  };
  const changeParameter = (parameter: ModelParameter, value: unknown, commit: boolean) => {
    const nextParameters = { ...parameters, [parameter.key]: value };
    if (commit) save({ parameters: nextParameters });
    else update({ parameters: nextParameters });
  };
  const addReference = (input: CanvasModality, assetId: string) => {
    save({ referenceAssetIds: {
      ...manualReferences,
      [input]: [...new Set([...(manualReferences[input] ?? []), assetId])],
    } });
  };
  const removeReference = (reference: PromptReference) => {
    const next = {
      ...draft,
      ...promptPatch(promptParts),
      referenceAssetIds: {
        ...manualReferences,
        [reference.modality]: (manualReferences[reference.modality] ?? [])
          .filter((assetId) => assetId !== reference.assetId),
      },
    };
    setDraft(next);
    onSave(next, reference);
  };
  const openAssetPicker = async () => {
    setAssetPickerOpen(true);
    setAssetPickerMode("actions");
    setAssetError("");
    if (libraryAssets.length || assetLoading) return;
    setAssetLoading(true);
    try {
      const result = await loadAssets();
      setLibraryAssets(result.assets);
    } catch (error) {
      setAssetError(error instanceof Error ? error.message : "素材库加载失败");
    } finally {
      setAssetLoading(false);
    }
  };
  const uploadReferenceFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const allowedTypes = new Set(draft.inputModalities ?? []);
    const filesToUpload = Array.from(files);
    const modalities = filesToUpload.map((file) => file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : null);
    if (modalities.some((input) => !input || !allowedTypes.has(input))) {
      setAssetError("所选素材类型不受当前模型支持");
      return;
    }
    setUploading(true);
    setAssetError("");
    try {
      const result = await uploadAssets(filesToUpload);
      const nextReferences = { ...manualReferences };
      result.assetIds.forEach((assetId, index) => {
        const input = modalities[index];
        if (input) nextReferences[input] = [...new Set([...(nextReferences[input] ?? []), assetId])];
      });
      save({ referenceAssetIds: nextReferences });
      const refreshed = await loadAssets();
      setLibraryAssets(refreshed.assets);
      setAssetPickerOpen(false);
    } catch (error) {
      setAssetError(error instanceof Error ? error.message : "素材上传失败");
    } finally {
      setUploading(false);
    }
  };
  const supportedReferenceTypes = new Set(draft.inputModalities ?? []);
  const visibleLibraryAssets = libraryAssets.filter((asset) => {
    if (!supportedReferenceTypes.has(asset.type as CanvasModality)) return false;
    if (assetFilter !== "all" && asset.type !== assetFilter) return false;
    const searchText = `${asset.id} ${String(asset.metadata.originalFilename ?? "")} ${String(asset.metadata.name ?? "")} ${String(asset.metadata.filename ?? "")}`.toLowerCase();
    return searchText.includes(assetSearch.trim().toLowerCase());
  });
  const addSelectedLibraryAssets = () => {
    const nextReferences = { ...manualReferences };
    for (const assetId of selectedAssetIds) {
      const asset = libraryAssets.find((item) => item.id === assetId);
      if (!asset || !supportedReferenceTypes.has(asset.type as CanvasModality)) continue;
      const input = asset.type as CanvasModality;
      nextReferences[input] = [...new Set([...(nextReferences[input] ?? []), asset.id])];
    }
    save({ referenceAssetIds: nextReferences });
    setAssetPickerOpen(false);
    setAssetPickerMode("actions");
    setSelectedAssetIds([]);
  };
  const runOperation = async () => {
    if (draft.kind !== "operation" || busy) return;
    const inputAssetId = incoming[0]?.assetId ?? manualIds[0]?.assetId;
    if (!inputAssetId) return;
    setBusy(true);
    setNotice("");
    const operation = String(draft.operation ?? "");
    const route = operation === "extract_audio"
      ? "/api/media/processing/extract-audio"
      : operation === "transcribe_audio"
        ? "/api/media/processing/transcribe-audio"
        : operation === "normalize_audio"
          ? "/api/media/processing/normalize-audio"
          : "/api/media/processing/upscale-video";
    const request = operation === "extract_audio"
      ? { videoAssetId: inputAssetId }
      : operation === "transcribe_audio"
        ? { audioAssetId: inputAssetId }
        : operation === "normalize_audio"
          ? { audioAssetId: inputAssetId }
          : { videoAssetId: inputAssetId, aspectRatio: parameters.aspectRatio ?? "16:9" };
    save({ status: "running" });
    try {
      const result = await requireJson<{ assetId?: string; cues?: unknown[]; detail?: string }>(
        await apiFetch(route, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
        }),
      );
      if (!result.assetId) throw new Error(result.detail ?? "媒体操作失败");
      save({
        status: "succeeded",
        resultAssetIds: [result.assetId],
        assetId: result.assetId,
        ...(Array.isArray(result.cues) ? { description: JSON.stringify(result.cues, null, 2) } : {}),
      });
    } catch (error) {
      save({ status: "failed" });
      setNotice(error instanceof Error ? error.message : "媒体操作失败");
    } finally {
      setBusy(false);
    }
  };
  const resumeTask = async (taskId: string) => {
    setBusy(true);
    setNotice("");
    let lastSavedStatus = String(draft.status ?? "running");
    try {
      const completed = await pollMediaTask(taskId, (next) => {
        if (["succeeded", "failed", "canceled"].includes(next.status)) return;
        if (next.status === lastSavedStatus) return;
        lastSavedStatus = next.status;
        save({ taskId, status: next.status });
      }, new AbortController().signal);
      save({
        taskId,
        status: completed.status,
        resultAssetIds: [...new Set([...(draft.resultAssetIds ?? []), ...completed.resultAssetIds])],
        selectedResultAssetId: completed.resultAssetIds[0] ?? draft.selectedResultAssetId,
      });
      if (completed.status === "failed") setNotice(completed.errorMessage || "生成失败");
    } catch (error) {
      save({ taskId, status: String(draft.status ?? "running") });
      setNotice(error instanceof Error ? error.message : "任务跟踪失败");
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    if (draft.kind !== "generation" || !model || busy || taskInProgress || modality === "text") return;
    const missing = missingPromptReferences(promptParts, promptReferences);
    if (missing.length) {
      setNotice(`${missing.join("、")}已移除，请在提示词中重新选择参考素材`);
      return;
    }
    setBusy(true);
    setNotice("");
    const invocationParameters: Record<string, unknown> = {
      ...parameters,
      aspectRatio: semanticParameterValue(model, "aspectRatio", parameters, "16:9"),
      resolution: semanticParameterValue(model, "resolution", parameters, "1K"),
      ...(modality === "video" ? {
        durationSeconds: semanticParameterValue(model, "duration", parameters, 5),
      } : {}),
    };
    const invocation = {
      ...draft,
      ...promptPatch(promptParts),
      providerId: model.providerId,
      modelId: model.id,
      taskType,
      parameters: invocationParameters,
      status: "queued",
    };
    save(invocation);
    try {
      const task = await createMediaTask({
        providerId: model.providerId,
        modelId: model.id,
        taskType,
        prompt: invocation.prompt,
        references,
        inputAssetIds: references.image ?? [],
        images: references.image ?? [],
        videos: references.video ?? [],
        audios: references.audio ?? [],
        parameters: invocation.parameters as Record<string, unknown>,
        clientRequestId: crypto.randomUUID(),
      });
      save({ ...invocation, taskId: task.id, status: task.status });
      let lastSavedStatus = task.status;
      try {
        const completed = await pollMediaTask(task.id, (next) => {
          if (["succeeded", "failed", "canceled"].includes(next.status)) return;
          if (next.status === lastSavedStatus) return;
          lastSavedStatus = next.status;
          save({ ...invocation, taskId: task.id, status: next.status });
        }, new AbortController().signal);
        save({
          ...invocation,
          taskId: task.id,
          status: completed.status,
          resultAssetIds: [...new Set([...(draft.resultAssetIds ?? []), ...completed.resultAssetIds])],
          selectedResultAssetId: completed.resultAssetIds[0] ?? draft.selectedResultAssetId,
        });
        if (completed.status === "failed") setNotice(completed.errorMessage || "生成失败");
      } catch (error) {
        save({ ...invocation, taskId: task.id, status: "running" });
        setNotice(error instanceof Error ? `${error.message}，可继续跟踪任务` : "跟踪中断，可继续跟踪任务");
      }
    } catch (error) {
      save({ ...invocation, status: "failed" });
      setNotice(error instanceof Error ? error.message : "生成失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="drama-node-editor">
      {draft.kind !== "generation" && <label>卡片名称<input value={String(draft.title ?? "")} maxLength={80} onChange={(event) => update({ title: event.target.value })} onBlur={() => save()} /></label>}
      {draft.kind !== "generation" && <label>内容类型
        <MivoSelect
          menuClassName="drama-canvas-select-menu"
          ariaLabel="内容类型"
          value={modality}
          disabled={draft.kind === "operation"}
          options={(["text", "image", "video", "audio"] as CanvasModality[]).map((item) => ({ value: item, label: modalityTitle(item) }))}
          onChange={(value) => {
            const nextModality = value as CanvasModality;
            update({
              modality: nextModality,
              inputModalities: draft.kind === "generation" && nextModality === "video" ? ["image", "video", "audio"] : nextModality === "image" ? ["image"] : [],
              outputModalities: [nextModality],
              taskType: nextModality === "video" ? "video_generation" : nextModality === "audio" ? "audio_processing" : `${nextModality}_generation`,
            });
          }}
        />
      </label>}
      {draft.kind === "operation" && (
        <label>操作类型
          <MivoSelect
            menuClassName="drama-canvas-select-menu"
            ariaLabel="操作类型"
            value={String(draft.operation ?? "extract_frame")}
            options={[
              { value: "extract_audio", label: "从视频提取音频" },
              { value: "transcribe_audio", label: "语音转文字" },
              { value: "normalize_audio", label: "音频响度标准化" },
              { value: "upscale_video", label: "视频超分" },
            ]}
            onChange={(operation) => {
              const ports: Partial<CanvasNodeData> = operation === "extract_audio"
                ? { inputModalities: ["video"], outputModalities: ["audio"], modality: "audio" }
                : operation === "transcribe_audio"
                  ? { inputModalities: ["audio"], outputModalities: ["text"], modality: "text" }
                  : operation === "normalize_audio"
                    ? { inputModalities: ["audio"], outputModalities: ["audio"], modality: "audio" }
                    : { inputModalities: ["video"], outputModalities: ["video"], modality: "video" };
              save({ operation, ...ports });
            }}
          />
        </label>
      )}
      {modality === "text" ? (
        <label>文本内容<textarea rows={5} value={String(draft.description ?? "")} onChange={(event) => update({ description: event.target.value })} onBlur={() => save()} /></label>
      ) : (
        draft.kind === "display" ? (
          <label>素材 ID<input value={String(draft.assetId ?? "")} placeholder="填写素材 ID" onChange={(event) => update({ assetId: event.target.value })} onBlur={() => save()} /></label>
        ) : null
      )}
      {draft.kind !== "display" && draft.kind !== "generation" && (draft.inputModalities ?? []).map((input) => (
        <label key={input}>参考{modalityTitle(input)}素材 ID<input
          value={(manualReferences[input] ?? []).join(", ")}
          placeholder="可由连线传入，也可填写逗号分隔的素材 ID"
          onChange={(event) => update({
            referenceAssetIds: {
              ...manualReferences,
              [input]: event.target.value.split(",").map((value) => value.trim()).filter(Boolean),
            },
          })}
          onBlur={() => save()}
        /></label>
      ))}
      {draft.kind === "operation" && (
        <>
          {notice && <p role="alert">{notice}</p>}
          <button type="button" disabled={locked || busy || (incoming.length === 0 && manualIds.length === 0)} onClick={() => void runOperation()}>{busy ? "处理中…" : "执行操作"}</button>
        </>
      )}
      {draft.kind === "generation" && (
        <div className="drama-generation-editor">
          <section className="drama-generation-references" aria-label="引用素材">
            <div className="drama-generation-reference-bar">
              <div className="drama-reference-list">
                <button
                  type="button"
                  className="drama-reference-add"
                  aria-label="添加参考素材"
                  title="添加本地素材或从素材库选择"
                  onClick={() => void openAssetPicker()}
                >
                  <Plus size={20} />
                </button>
                {promptReferences.map((reference) => (
                  <ReferenceButton
                    key={`${reference.modality}-${reference.assetId}`}
                    reference={reference}
                    url={assetUrls[reference.assetId]}
                    disabled={locked}
                    onInsert={() => promptEditorRef.current?.insertReference(reference)}
                    onRemove={() => removeReference(reference)}
                  />
                ))}
              </div>
              <button type="button" className="drama-generation-agent-reference" onClick={onContext}>
                <ArrowUpRight size={14} />引用到 Agent
              </button>
            </div>
            {assetPickerOpen && assetPickerMode === "actions" && (
              <div className="drama-asset-picker" role="menu" aria-label="添加参考素材">
                  <div className="drama-asset-picker-actions">
                    <label className="drama-asset-upload" role="menuitem">
                      <Upload size={15} />{uploading ? "上传中…" : "本地上传"}
                      <input type="file" multiple accept={(draft.inputModalities ?? []).map((input) => `${input}/*`).join(",")} disabled={uploading || locked} onChange={(event) => void uploadReferenceFiles(event.currentTarget.files)} />
                    </label>
                    <button type="button" role="menuitem" onClick={() => { setAssetPickerMode("library"); setSelectedAssetIds([]); setAssetSearch(""); setAssetFilter("all"); }}><ImageIcon size={15} />从素材库选择</button>
                    <button type="button" role="menuitem" onClick={() => { setAssetPickerOpen(false); onPickFromCanvas(); }}><Focus size={15} />在画布中选择</button>
                  </div>
                {assetError && <p role="alert">{assetError}</p>}
              </div>
            )}
          </section>

          <div className={`drama-generation-prompt${promptExpanded ? " is-expanded" : ""}`}>
            <PromptEditor
              ref={promptEditorRef}
              parts={promptParts}
              references={promptReferences}
              assetUrls={assetUrls}
              disabled={locked}
              onChange={(parts) => update(promptPatch(parts))}
              onCommit={(parts) => save(promptPatch(parts))}
            />
            <button type="button" className="drama-generation-expand" aria-label={promptExpanded ? "收起提示词" : "展开提示词"} aria-pressed={promptExpanded} title={promptExpanded ? "收起提示词" : "展开提示词"} onClick={() => setPromptExpanded((expanded) => !expanded)}>
              <Maximize2 size={14} />
            </button>
          </div>

          <section className="drama-generation-settings" aria-label="生成参数">
            <label className="drama-model-select">
              <MivoSelect
                menuClassName="drama-canvas-select-menu"
                ariaLabel="模型"
                value={model?.id ?? ""}
                placeholder="选择模型"
                options={compatibleModels.map((item) => ({ value: item.id, label: item.name.replace(/\s*[（(]ComfyUI[）)]/gi, "") }))}
                onChange={(value) => {
                  const selected = compatibleModels.find((item) => item.id === value);
                  if (!selected) return;
                  const accepted = selected.references?.reduce<CanvasModality[]>(
                    (result, reference) => {
                      if (reference.type !== "file") result.push(reference.type);
                      return result;
                    },
                    [],
                  );
                  save({
                    modelId: selected.id,
                    providerId: selected.providerId,
                    parameters: Object.fromEntries(
                      (selected.parameters ?? [])
                        .filter((parameter) => parameter.type !== "assets" && parameter.default !== undefined)
                        .map((parameter) => [parameter.key, parameter.default]),
                    ),
                    inputModalities: accepted?.length ? accepted : [],
                    referenceAssetIds: Object.fromEntries(
                      (accepted ?? []).map((input) => [input, manualReferences[input] ?? []]),
                    ),
                  });
                }}
              />
            </label>

            {primaryParameters.length > 0 && (
              <button
                ref={settingsTriggerRef}
                type="button"
                className="drama-generation-settings-trigger"
                aria-label="生成参数"
                aria-haspopup="dialog"
                aria-expanded={settingsOpen}
                disabled={locked}
                onClick={() => setSettingsOpen((open) => !open)}
              >
                <SlidersHorizontal size={14} />
                <span>{compactSettingsSummary || "参数"}</span>
              </button>
            )}
            {settingsOpen && settingsPosition && typeof document !== "undefined" && createPortal(
              <div
                ref={settingsPopoverRef}
                className="drama-generation-settings-popover"
                role="dialog"
                aria-label="生成参数"
                style={settingsPosition}
              >
                <header>
                  <strong>生成参数</strong>
                  <button type="button" aria-label="关闭生成参数" onClick={() => setSettingsOpen(false)}><X size={14} /></button>
                </header>
                <div className="drama-generation-settings-fields">
                  {primaryParameters.map((parameter) => (
                    <label key={parameter.key}>
                      <span>{parameter.label}{parameter.required && <em>必填</em>}</span>
                      <WorkflowParameterControl
                        parameter={parameter}
                        value={parameters[parameter.key] ?? parameter.default}
                        disabled={locked}
                        onChange={(value, commit) => changeParameter(parameter, value, commit)}
                        onCommit={(value) => changeParameter(parameter, value, true)}
                      />
                    </label>
                  ))}
                </div>
              </div>,
              document.body,
            )}
            {secondaryParameters.length > 0 && (
              <div className="drama-generation-secondary-settings" onWheel={(event) => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY; }}>
                {secondaryParameters.map((parameter) => (
                  <label className={`drama-generation-secondary-parameter is-${parameterIdentity(parameter)}`} key={parameter.key}>
                    <span>{parameter.label}</span>
                    <WorkflowParameterControl
                      parameter={parameter}
                      value={parameters[parameter.key] ?? parameter.default}
                      disabled={locked}
                      compact
                      onChange={(value, commit) => changeParameter(parameter, value, commit)}
                      onCommit={(value) => changeParameter(parameter, value, true)}
                    />
                  </label>
                ))}
              </div>
            )}
            {notice && <p role="alert" className="drama-generation-notice">{notice}</p>}
            <div className="drama-generation-actions">
              <button
                type="button"
                className={`drama-generate-button${busy ? " is-busy" : ""}`}
                disabled={locked || busy || (taskInProgress && !canResumeTask) || !model || modality === "text"}
                onClick={() => void (taskInProgress && canResumeTask ? resumeTask(String(draft.taskId)) : run())}
              >
                {busy
                  ? <LoaderCircle size={15} className="drama-generation-spinner" />
                  : taskInProgress
                    ? <RotateCw size={15} />
                    : <WandSparkles size={15} />}
                {busy ? (draft.taskId ? "处理中" : "提交中") : taskInProgress ? "继续跟踪" : "生成"}
              </button>
              {!busy && (draft.status && draft.status !== "idle") && (
                <span className={`drama-generation-status is-${String(draft.status ?? "idle")}`} role="status">
                  <span className="drama-generation-status-dot" aria-hidden="true" />
                  {statusLabel(String(draft.status ?? "idle"))}
                </span>
              )}
            </div>
          </section>
        </div>
      )}
      {assetPickerOpen && assetPickerMode === "library" && typeof document !== "undefined" && createPortal(
        <div className="drama-library-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setAssetPickerOpen(false);
            setAssetPickerMode("actions");
          }
        }} onKeyDown={(event) => {
          if (event.key === "Escape") {
            setAssetPickerOpen(false);
            setAssetPickerMode("actions");
          }
        }}>
          <section className="drama-library-modal" role="dialog" aria-modal="true" aria-label="从素材库选择">
            <header className="drama-library-modal-header">
              <div>
                <h2>选择参考素材</h2>
                <span>选择素材后添加到当前生成卡片</span>
              </div>
              <button type="button" aria-label="关闭素材库" onClick={() => { setAssetPickerOpen(false); setAssetPickerMode("actions"); }}><X size={18} /></button>
            </header>
            <div className="drama-library-toolbar">
              <div className="drama-library-tabs" role="tablist" aria-label="素材类型">
                <button type="button" role="tab" aria-selected={assetFilter === "all"} onClick={() => setAssetFilter("all")}>全部</button>
                {(draft.inputModalities ?? []).filter((input, index, list) => list.indexOf(input) === index).map((input) => (
                  <button type="button" role="tab" aria-selected={assetFilter === input} key={input} onClick={() => setAssetFilter(input)}>{modalityTitle(input)}</button>
                ))}
              </div>
              <label className="drama-library-search">
                <Search size={15} />
                <input aria-label="搜索素材" placeholder="搜索素材" value={assetSearch} onChange={(event) => setAssetSearch(event.target.value)} />
              </label>
            </div>
            {assetError && <p role="alert" className="drama-library-error">{assetError}</p>}
            <div className="drama-library-modal-content">
              {assetLoading ? <p className="drama-library-empty">正在加载素材…</p> : visibleLibraryAssets.length ? (
                <div className="drama-library-modal-grid">
                  {visibleLibraryAssets.map((asset) => {
                    const selected = selectedAssetIds.includes(asset.id);
                    const title = String(asset.metadata.originalFilename ?? asset.metadata.name ?? asset.metadata.filename ?? asset.id.slice(0, 12));
                    return (
                      <button type="button" key={asset.id} className={`drama-library-asset${selected ? " is-selected" : ""}`} aria-pressed={selected} onClick={() => setSelectedAssetIds((current) => selected ? current.filter((id) => id !== asset.id) : [...current, asset.id])} title={title}>
                        <div className="drama-library-asset-preview">
                          {asset.type === "image" ? <img src={backendResourceUrl(asset.url)} alt="" loading="lazy" /> : asset.type === "video" ? <video src={backendResourceUrl(asset.url)} muted preload="metadata" /> : <AudioLines size={26} />}
                          <span className="drama-library-asset-type">{modalityTitle(asset.type as CanvasModality)}</span>
                          {selected && <span className="drama-library-asset-check">✓</span>}
                        </div>
                        <span className="drama-library-asset-title">{title}</span>
                      </button>
                    );
                  })}
                </div>
              ) : <p className="drama-library-empty">没有找到可用于当前模型的素材</p>}
            </div>
            <footer className="drama-library-modal-footer">
              <span>已选 {selectedAssetIds.length} 项</span>
              <div>
                <button type="button" onClick={() => { setAssetPickerOpen(false); setAssetPickerMode("actions"); }}>取消</button>
                <button type="button" className="is-primary" disabled={!selectedAssetIds.length || locked} onClick={addSelectedLibraryAssets}>添加引用</button>
              </div>
            </footer>
          </section>
        </div>,
        document.body,
      )}
    </section>
  );
}

function NoteEditor({
  note,
  locked,
  onSave,
}: {
  note: CardData;
  locked: boolean;
  onSave: (title: string, description: string) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [description, setDescription] = useState(note.description);
  const changed = title !== note.title || description !== note.description;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const trimmedTitle = title.trim();
        if (!trimmedTitle) return;
        setTitle(trimmedTitle);
        onSave(trimmedTitle, description);
      }}
    >
      <label>
        名称
        <input
          maxLength={maxTitle}
          required
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        笔记
        <textarea
          rows={3}
          maxLength={maxNote}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <div>
        <button type="submit" disabled={!changed || !title.trim() || locked}>
          保存笔记
        </button>
      </div>
    </form>
  );
}

function MediaPreview({
  media,
  onClose,
}: {
  media: CanvasMedia;
  onClose: () => void;
}) {
  return (
    <dialog
      ref={(dialog) => {
        if (dialog && !dialog.open) dialog.showModal();
      }}
      className="drama-media-preview"
      onClose={onClose}
      aria-label={media.title}
    >
      <header>
        <strong>{media.title}</strong>
        <form method="dialog">
          <button>关闭</button>
        </form>
      </header>
      {media.kind === "video" ? (
        <video
          aria-label={media.title}
          src={assetUrl(media)}
          controls
          playsInline
          autoPlay
        />
      ) : (
        <img src={assetUrl(media)} alt={media.title} />
      )}
    </dialog>
  );
}
