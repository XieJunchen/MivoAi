import { dramaStages, type DramaStage } from "./productionStages";
import type { PromptDocument } from "./promptReferences";
import type {
  DramaDocument,
  DramaEntity,
  DramaEpisode,
  DramaProject,
} from "./types";

type Point = { x: number; y: number };
export type CanvasViewport = Point & {
  zoom: number;
  width?: number;
  height?: number;
};
export type CanvasNode = {
  id: string;
  type?: string;
  position: Point;
  data?: Record<string, unknown>;
};
export type CanvasModality = "text" | "image" | "video" | "audio";
export type CanvasCardKind = "display" | "generation" | "operation";
export type CanvasNodeData = Record<string, unknown> & {
  kind?: CanvasCardKind;
  modality?: CanvasModality;
  inputModalities?: CanvasModality[];
  outputModalities?: CanvasModality[];
  title?: string;
  description?: string;
  assetId?: string;
  resultAssetIds?: string[];
  selectedResultAssetId?: string;
  modelId?: string;
  providerId?: string;
  taskType?: string;
  prompt?: string;
  promptDocument?: PromptDocument;
  parameters?: Record<string, unknown>;
  status?: string;
  operation?: string;
  referenceAssetIds?: Partial<Record<CanvasModality, string[]>>;
};
export type CanvasEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
};
export type CanvasSnapshot = {
  version: number;
  revision: number;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  viewport: CanvasViewport | Record<string, never>;
};
export type CanvasMedia = {
  assetId: string;
  kind: "image" | "video" | "audio";
  title: string;
};
export type ProductionCard = {
  stage: DramaStage;
  caption: string;
  text?: string;
  media?: CanvasMedia;
};

export function createCanvasNode(
  kind: CanvasCardKind,
  modality: CanvasModality,
  position: Point,
): CanvasNode {
  const shared = {
    id: crypto.randomUUID(),
    position,
  };
  if (kind === "display") {
    return {
      ...shared,
      type: "display",
      data: {
        kind,
        modality,
        title: modalityTitle(modality),
        description: "",
        inputModalities: [modality],
        outputModalities: [modality],
      },
    };
  }
  if (kind === "generation") {
    return {
      ...shared,
      type: "generation",
      data: {
        kind,
        modality,
        title: `生成${modalityTitle(modality)}`,
        prompt: "",
        providerId: "",
        modelId: "",
        taskType: `${modality}_generation`,
        parameters: {},
        status: "idle",
        inputModalities: modality === "video" ? ["image", "video", "audio"] : ["image"],
        outputModalities: [modality],
      },
    };
  }
  const operation = modality === "audio"
    ? "extract_audio"
    : modality === "video"
      ? "upscale_video"
      : "transcribe_audio";
  const operationPorts = operation === "extract_audio"
    ? { inputModalities: ["video"], outputModalities: ["audio"] }
    : operation === "transcribe_audio"
      ? { inputModalities: ["audio"], outputModalities: ["text"] }
      : { inputModalities: ["video"], outputModalities: ["video"] };
  return {
    ...shared,
    type: "operation",
    data: {
      kind,
      modality: operation === "transcribe_audio" ? "text" : modality,
      title: operation === "extract_audio" ? "提取音频" : operation === "transcribe_audio" ? "语音转文字" : "视频超分",
      operation,
      ...operationPorts,
      status: "idle",
    },
  };
}

function modalityTitle(modality: CanvasModality) {
  return {
    text: "文本",
    image: "图片",
    video: "视频",
    audio: "语音",
  }[modality];
}

const stagePositions: Record<DramaStage["id"], Point> = {
  brief: { x: 0, y: 110 },
  bible: { x: 0, y: 355 },
  script: { x: 280, y: 0 },
  breakdown: { x: 280, y: 245 },
  assets: { x: 280, y: 490 },
  keyframes: { x: 580, y: 88 },
  clips: { x: 580, y: 375 },
  timeline: { x: 900, y: 228 },
};

const stageLinks = [
  ["brief", "script"],
  ["brief", "bible"],
  ["bible", "assets"],
  ["script", "breakdown"],
  ["breakdown", "keyframes"],
  ["assets", "keyframes"],
  ["keyframes", "clips"],
  ["clips", "timeline"],
] as const;

export function createCanvasLayout(): Pick<CanvasSnapshot, "nodes" | "edges"> {
  return {
    nodes: dramaStages.map(({ id }) => ({
      id,
      type: "production",
      position: stagePositions[id],
    })),
    edges: stageLinks.map(([source, target]) => ({
      id: `${source}-${target}`,
      source,
      target,
      sourceHandle: "output",
      targetHandle: "input",
    })),
  };
}

export function withProductionStages(snapshot: CanvasSnapshot): CanvasSnapshot {
  const layout = createCanvasLayout();
  const normalized = {
    ...snapshot,
    edges: snapshot.edges.map((edge) => {
      return {
        ...edge,
        sourceHandle: "output",
        targetHandle: "input",
      };
    }),
  };
  const ids = new Set(normalized.nodes.map((node) => node.id));
  const missing = layout.nodes.filter((node) => !ids.has(node.id));
  if (!missing.length) return normalized;
  const completeLayout = missing.length === layout.nodes.length;
  const offset =
    completeLayout && normalized.nodes.length
      ? Math.max(...normalized.nodes.map((node) => node.position.x)) + 300
      : 0;
  return {
    ...normalized,
    nodes: [
      ...normalized.nodes,
      ...missing.map((node) => ({
        ...node,
        position: { ...node.position, x: node.position.x + offset },
      })),
    ],
    edges: completeLayout
      ? [...normalized.edges, ...layout.edges]
      : normalized.edges,
    viewport: completeLayout ? {} : normalized.viewport,
  };
}

export function productionCards(
  project: DramaProject,
  documents: DramaDocument[],
  episodes: DramaEpisode[],
  entities: DramaEntity[],
): Record<DramaStage["id"], ProductionCard> {
  const bible = documents.find(({ kind }) => kind === "story_bible");
  const script = documents.find(({ kind }) => kind === "script");
  const scenes = episodes.flatMap((episode) => episode.scenes);
  const shots = scenes.flatMap((scene) => scene.shots);
  const images = shots.filter(
    (shot) => shot.firstFrameAssetId ?? shot.storyboardAssetId,
  );
  const clips = shots.filter((shot) => shot.videoAssetId);
  const exports = episodes.filter((episode) => episode.exportAssetId);
  const entity = entities.find((item) => item.primaryAssetId);
  const image = images[0];
  const clip = clips[0];
  const output = exports[0];
  const details: Record<DramaStage["id"], Omit<ProductionCard, "stage">> = {
    brief: {
      caption: `${project.format} · ${project.visualStyle}`,
      text: project.idea,
    },
    bible: {
      caption: bible ? `版本 ${bible.version}` : "待创建",
      text: bible?.content,
    },
    script: {
      caption: script ? `版本 ${script.version}` : "待创建",
      text: script?.content,
    },
    breakdown: {
      caption: `${episodes.length} 集 · ${scenes.length} 场 · ${shots.length} 个镜头`,
      text: episodes
        .slice(0, 3)
        .map((episode) => episode.title)
        .join(" / "),
    },
    assets: {
      caption: `${entities.length} 个制作资产`,
      media: entity?.primaryAssetId
        ? { kind: "image", assetId: entity.primaryAssetId, title: entity.name }
        : undefined,
    },
    keyframes: {
      caption: `${images.length} / ${shots.length} 个镜头有画面`,
      media: shotMedia(
        image?.firstFrameAssetId ?? image?.storyboardAssetId,
        "image",
        image?.title,
      ),
    },
    clips: {
      caption: `${clips.length} / ${shots.length} 个镜头有视频`,
      media: shotMedia(clip?.videoAssetId, "video", clip?.title),
    },
    timeline: {
      caption: `${exports.length} / ${episodes.length} 集已导出`,
      media: shotMedia(output?.exportAssetId, "video", output?.title),
    },
  };
  return Object.fromEntries(
    dramaStages.map((stage) => [stage.id, { stage, ...details[stage.id] }]),
  ) as Record<DramaStage["id"], ProductionCard>;
}

function shotMedia(
  assetId: string | null | undefined,
  kind: CanvasMedia["kind"],
  title?: string,
): CanvasMedia | undefined {
  return assetId ? { assetId, kind, title: title || "制作素材" } : undefined;
}
