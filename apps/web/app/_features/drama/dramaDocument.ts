import type {
  DramaAudit,
  DramaDocument,
  DramaEntity,
  DramaEpisode,
  DramaProject,
  DramaShot,
} from "./types";

/**
 * One drama is one executable document. It carries everything an agent needs
 * to resume work on its own: inputs, decisions, script versions, assets and
 * their generated slots, episodes/scenes/shots, every artifact with prompt,
 * model, references and result, the edit timeline, reviews, history and the
 * agent's current plan.
 */
export const DRAMA_SCHEMA_VERSION = "2.0";

export type MediaKind = "image" | "video" | "audio" | "text";

export type ArtifactRole =
  | "character_sheet"
  | "location_master"
  | "prop_hero"
  | "costume_look"
  | "style_board"
  | "first_frame"
  | "last_frame"
  | "grid9"
  | "storyboard"
  | "video"
  | "voice"
  | "music"
  | "ambience"
  | "sfx"
  | "subtitle"
  | "final";

export type ArtifactReference = {
  assetId: string;
  role: "character" | "location" | "prop" | "costume" | "style" | "frame" | "audio";
  note: string;
};

export type MediaArtifact = {
  id: string;
  type: MediaKind;
  role: ArtifactRole;
  prompt: string;
  negativePrompt: string;
  providerId: string | null;
  modelId: string | null;
  parameters: Record<string, unknown>;
  references: ArtifactReference[];
  result: {
    assetId: string;
    width: number | null;
    height: number | null;
    durationSeconds: number | null;
  } | null;
  status: "idle" | "queued" | "running" | "succeeded" | "failed";
  attempts: Array<{
    at: string;
    status: string;
    taskId: string | null;
    error: string;
  }>;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ProjectAsset = {
  id: string;
  kind: "character" | "location" | "prop" | "costume" | "style";
  name: string;
  description: string;
  status: "draft" | "review" | "locked";
  version: number;
  voice: { name: string; rate: number } | null;
  traits: Record<string, string>;
  slots: MediaArtifact[];
  primaryArtifact: MediaArtifact | null;
  createdAt: string;
  updatedAt: string;
};

export type DialogueLine = {
  speaker: string;
  text: string;
  delivery: string;
};

export type ShotNode = {
  id: string;
  index: number;
  sceneId: string;
  title: string;
  description: string;
  durationSeconds: number;
  status: "planned" | "keyframe_ready" | "clip_ready" | "approved";
  camera: {
    shotSize: string;
    angle: string;
    movement: string;
    lens: string;
    composition: string;
    lighting: string;
  };
  performance: {
    action: string;
    expression: string;
    blocking: string;
  };
  sound: {
    dialogue: DialogueLine[];
    ambience: string;
    sfx: string;
  };
  transition: string;
  characterIds: string[];
  propIds: string[];
  locationId: string | null;
  continuityNotes: string[];
  artifacts: MediaArtifact[];
};

export type SceneNode = {
  id: string;
  number: number;
  heading: string;
  summary: string;
  status: string;
  shots: ShotNode[];
};

export type TimelineClip = {
  id: string;
  shotId: string;
  startSeconds: number;
  endSeconds: number;
  assetId: string | null;
  label: string;
};

export type EditTimeline = {
  fps: number;
  resolution: string;
  durationSeconds: number;
  tracks: {
    video: TimelineClip[];
    voice: TimelineClip[];
    music: TimelineClip[];
    ambience: TimelineClip[];
  };
  subtitles: Array<{
    startSeconds: number;
    endSeconds: number;
    text: string;
  }>;
  audioMix: {
    musicAssetId: string | null;
    musicVolumeDb: number | null;
    ambienceAssetId: string | null;
    ambienceVolumeDb: number | null;
    ducking: boolean;
  };
  transitions: string;
};

export type EpisodeNode = {
  id: string;
  number: number;
  title: string;
  logline: string;
  synopsis: string;
  status: string;
  targetDurationSeconds: number;
  scenes: SceneNode[];
  timeline: EditTimeline;
  finalArtifact: MediaArtifact | null;
  exportManifestId: string | null;
};

export type ReviewGate = {
  stage: string;
  status: string;
  reviewer: string | null;
  decision: string | null;
  notes: string[];
  reviewedAt: string | null;
};

export type DramaEvent = {
  id: string;
  at: string;
  type: string;
  targetId: string;
  summary: string;
  actor: "agent" | "user" | "system";
};

export type AgentPlanStep = {
  id: string;
  title: string;
  stage: string;
  status: "pending" | "in_progress" | "done" | "blocked";
  targetIds: string[];
  note: string;
};

export type DramaDocumentJson = {
  schemaVersion: string;
  project: {
    id: string;
    title: string;
    status: string;
    revision: number;
    language: string;
    aspectRatio: string;
    visualStyle: string;
    createdAt: string;
    updatedAt: string;
  };
  source: {
    idea: string;
    logline: string;
    notes: string;
    references: ArtifactReference[];
  };
  preferences: {
    audience: string;
    genres: string[];
    tone: string;
    pacing: string;
    language: string;
    episodeCount: number;
    targetEpisodeDurationSeconds: number;
    contentRating: string;
    mustInclude: string[];
    mustAvoid: string[];
    styleKeywords: string[];
    freeform: Record<string, string>;
  };
  script: {
    status: string;
    version: number;
    logline: string;
    synopsis: string;
    outline: string;
    screenplay: string;
    storyBible: string;
    lockedAt: string | null;
    versions: Array<{
      version: number;
      status: string;
      title: string;
      updatedAt: string;
    }>;
  };
  assets: {
    characters: ProjectAsset[];
    locations: ProjectAsset[];
    props: ProjectAsset[];
    costumes: ProjectAsset[];
    styles: ProjectAsset[];
  };
  production: {
    currentStage: string;
    stageHistory: Array<{ stage: string; enteredAt: string; note: string }>;
    gates: ReviewGate[];
    targets: {
      episodeCount: number;
      totalDurationSeconds: number;
    };
    episodes: EpisodeNode[];
    finalVideo: {
      exportedEpisodes: number;
      totalEpisodes: number;
    };
    audit: {
      score: number;
      issues: Array<{ code: string; severity: string; message: string }>;
    };
  };
  agent: {
    objective: string;
    constraints: string[];
    allowedTools: string[];
    plan: AgentPlanStep[];
    nextActions: string[];
    blockers: string[];
    checkpoint: {
      stage: string;
      episodeId: string | null;
      shotId: string | null;
      note: string;
    };
  };
  history: DramaEvent[];
};

const stageLabels: Record<string, string> = {
  brief: "创意输入",
  bible: "故事设定",
  script: "剧本",
  breakdown: "镜头拆解",
  assets: "资产",
  keyframes: "分镜画面",
  clips: "镜头视频",
  timeline: "剪辑合成",
};

const assetKinds: Record<
  DramaEntity["kind"],
  "characters" | "locations" | "props" | "costumes" | "styles"
> = {
  character: "characters",
  location: "locations",
  prop: "props",
  costume: "costumes",
  style: "styles",
};

const artifactRoles: Record<DramaEntity["kind"], ArtifactRole> = {
  character: "character_sheet",
  location: "location_master",
  prop: "prop_hero",
  costume: "costume_look",
  style: "style_board",
};

const shotArtifactSlots: Array<{
  role: ArtifactRole;
  type: MediaKind;
  promptKey: string;
  assetKey: keyof DramaShot;
}> = [
  { role: "first_frame", type: "image", promptKey: "first_frame", assetKey: "firstFrameAssetId" },
  { role: "last_frame", type: "image", promptKey: "last_frame", assetKey: "lastFrameAssetId" },
  { role: "grid9", type: "image", promptKey: "grid9", assetKey: "grid9AssetId" },
  { role: "storyboard", type: "image", promptKey: "storyboard", assetKey: "storyboardAssetId" },
  { role: "video", type: "video", promptKey: "video", assetKey: "videoAssetId" },
  { role: "voice", type: "audio", promptKey: "audio", assetKey: "audioAssetId" },
];

export function buildDramaDocument(input: {
  project: DramaProject;
  documents: DramaDocument[];
  entities: DramaEntity[];
  episodes: DramaEpisode[];
  audit: DramaAudit | null;
}): DramaDocumentJson {
  const { project, documents, entities, episodes, audit } = input;
  const brief = documents.find((item) => item.kind === "brief");
  const script = documents.find((item) => item.kind === "script");
  const bible = documents.find((item) => item.kind === "story_bible");
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));

  const assets: DramaDocumentJson["assets"] = {
    characters: [],
    locations: [],
    props: [],
    costumes: [],
    styles: [],
  };
  for (const entity of entities) {
    assets[assetKinds[entity.kind]].push(toProjectAsset(entity));
  }

  const episodeNodes = episodes.map((episode) =>
    toEpisodeNode(episode, entityById),
  );
  const totalSeconds = episodeNodes.reduce(
    (total, episode) => total + episode.timeline.durationSeconds,
    0,
  );
  const preferences = parseBrief(brief?.content ?? "");
  const scriptReady = Boolean(script?.content?.trim());
  const assetsReady = entities.length > 0;
  const shots = episodeNodes.flatMap((episode) =>
    episode.scenes.flatMap((scene) => scene.shots),
  );
  const framesReady = shots.filter((shot) =>
    shot.artifacts.some((item) => item.role === "first_frame" && item.result),
  ).length;
  const videosReady = shots.filter((shot) =>
    shot.artifacts.some((item) => item.role === "video" && item.result),
  ).length;
  const exported = episodes.filter((episode) => episode.exportAssetId).length;
  const preferencesNode: DramaDocumentJson["preferences"] = {
    audience: preferences["目标观众"] ?? "",
    genres: [],
    tone: "",
    pacing: "",
    language: "zh-CN",
    episodeCount: episodes.length,
    targetEpisodeDurationSeconds: Math.round(
      totalSeconds / Math.max(episodes.length, 1),
    ),
    contentRating: "",
    mustInclude: [],
    mustAvoid: [],
    styleKeywords: project.visualStyle ? [project.visualStyle] : [],
    freeform: preferences,
  };
  const constraints = [
    preferences["制作约束"] ?? "",
    ...preferencesNode.mustAvoid,
  ].filter(Boolean);

  return {
    schemaVersion: DRAMA_SCHEMA_VERSION,
    project: {
      id: project.id,
      title: project.title,
      status: project.status,
      revision: calculateRevision(documents, episodes),
      language: "zh-CN",
      aspectRatio: project.format,
      visualStyle: project.visualStyle,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    },
    source: {
      idea: project.idea,
      logline: project.idea,
      notes: "",
      references: [],
    },
    preferences: preferencesNode,
    script: {
      status: script?.status ?? "missing",
      version: script?.version ?? 0,
      logline: project.idea,
      synopsis: "",
      outline: bible?.content ?? "",
      screenplay: script?.content ?? "",
      storyBible: bible?.content ?? "",
      lockedAt: script?.status === "approved" ? script.updatedAt : null,
      versions: documents.map((document) => ({
        version: document.version,
        status: document.status,
        title: document.title,
        updatedAt: document.updatedAt,
      })),
    },
    assets,
    production: {
      currentStage: stageLabels[project.activeStage] ?? project.activeStage,
      stageHistory: project.stages.map((stage) => ({
        stage,
        enteredAt: "",
        note: "",
      })),
      gates: [],
      targets: {
        episodeCount: episodes.length,
        totalDurationSeconds: Math.round(totalSeconds),
      },
      episodes: episodeNodes,
      finalVideo: {
        exportedEpisodes: exported,
        totalEpisodes: episodes.length,
      },
      audit: {
        score: audit?.score ?? 0,
        issues: (audit?.issues ?? []).map((issue) => ({
          code: issue.code,
          severity: issue.severity,
          message: issue.message,
        })),
      },
    },
    agent: {
      objective: project.idea,
      constraints,
      allowedTools: [
        "zaojing_get_drama_canvas",
        "zaojing_update_drama_canvas",
        "zaojing_get_drama_control_room",
        "zaojing_review_drama_stage",
      ],
      plan: [
        planStep("script", "完成并锁定剧本", scriptReady),
        planStep("assets", "建立角色、场景、道具资产", assetsReady),
        planStep("keyframes", "为每个镜头生成首帧", framesReady === shots.length && shots.length > 0),
        planStep("clips", "生成镜头视频与配音", videosReady === shots.length && shots.length > 0),
        planStep("timeline", "合成整集并导出", exported === episodes.length && episodes.length > 0),
      ],
      nextActions: shots.length
        ? [
            videosReady < shots.length ? "生成缺少视频的镜头" : "",
            exported < episodes.length ? "合成尚未导出的分集" : "",
          ].filter(Boolean)
        : ["确认剧本并拆分镜头"],
      blockers: (audit?.issues ?? [])
        .filter((issue) => issue.severity === "error")
        .map((issue) => issue.message),
      checkpoint: {
        stage: project.activeStage,
        episodeId: episodes[0]?.id ?? null,
        shotId: shots[0]?.id ?? null,
        note: "",
      },
    },
    history: buildHistory(documents, episodes),
  };
}

function toProjectAsset(entity: DramaEntity): ProjectAsset {
  const slots = Object.entries(entity.assetSlots ?? {}).map(
    ([slot, assetId]) =>
      ({
        id: `${entity.id}:${slot}`,
        type: "image",
        role: artifactRoles[entity.kind],
        prompt: entity.assetPrompts?.[slot] ?? "",
        negativePrompt: "",
        providerId: null,
        modelId: null,
        parameters: {},
        references: [],
        result: assetId
          ? { assetId, width: null, height: null, durationSeconds: null }
          : null,
        status: assetId ? "succeeded" : "idle",
        attempts: [],
        createdAt: null,
        updatedAt: entity.updatedAt,
      }) as MediaArtifact,
  );
  const primary = entity.primaryAssetId
    ? ({
        id: `${entity.id}:primary`,
        type: "image",
        role: artifactRoles[entity.kind],
        prompt: "",
        negativePrompt: "",
        providerId: null,
        modelId: null,
        parameters: {},
        references: [],
        result: {
          assetId: entity.primaryAssetId,
          width: null,
          height: null,
          durationSeconds: null,
        },
        status: "succeeded",
        attempts: [],
        createdAt: null,
        updatedAt: entity.updatedAt,
      } as MediaArtifact)
    : null;

  return {
    id: entity.id,
    kind: entity.kind,
    name: entity.name,
    description: entity.description,
    status:
      entity.status === "locked"
        ? "locked"
        : entity.primaryAssetId
          ? "review"
          : "draft",
    version: 1,
    voice: entity.voiceName
      ? { name: entity.voiceName, rate: entity.voiceRate }
      : null,
    traits: entity.profile ?? {},
    slots,
    primaryArtifact: primary,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

function toEpisodeNode(
  episode: DramaEpisode,
  entityById: Map<string, DramaEntity>,
): EpisodeNode {
  const scenes = episode.scenes.map((scene) => ({
    id: scene.id,
    number: scene.sceneNumber,
    heading: scene.heading,
    summary: scene.summary,
    status: scene.status,
    shots: scene.shots.map((shot, index) =>
      toShotNode(shot, index, entityById),
    ),
  }));
  const durationSeconds = scenes
    .flatMap((scene) => scene.shots)
    .reduce((total, shot) => total + shot.durationSeconds, 0);
  let cursor = 0;
  const videoClips: TimelineClip[] = [];
  const voiceClips: TimelineClip[] = [];
  for (const scene of scenes) {
    for (const shot of scene.shots) {
      videoClips.push({
        id: `video:${shot.id}`,
        shotId: shot.id,
        startSeconds: cursor,
        endSeconds: cursor + shot.durationSeconds,
        assetId:
          shot.artifacts.find((item) => item.role === "video")?.result?.assetId ??
          null,
        label: shot.title,
      });
      const voice = shot.artifacts.find((item) => item.role === "voice")?.result
        ?.assetId;
      if (voice) {
        voiceClips.push({
          id: `voice:${shot.id}`,
          shotId: shot.id,
          startSeconds: cursor,
          endSeconds: cursor + shot.durationSeconds,
          assetId: voice,
          label: shot.title,
        });
      }
      cursor += shot.durationSeconds;
    }
  }

  return {
    id: episode.id,
    number: episode.episodeNumber,
    title: episode.title,
    logline: episode.synopsis,
    synopsis: episode.synopsis,
    status: episode.status,
    targetDurationSeconds: Math.round(durationSeconds),
    scenes,
    timeline: {
      fps: 24,
      resolution: "",
      durationSeconds: Math.round(durationSeconds),
      tracks: {
        video: videoClips,
        voice: voiceClips,
        music: [],
        ambience: [],
      },
      subtitles: episode.subtitleCues.map((cue) => ({
        startSeconds: cue.startSeconds,
        endSeconds: cue.endSeconds,
        text: cue.text,
      })),
      audioMix: {
        musicAssetId: episode.audioMix.musicAssetId,
        musicVolumeDb: episode.audioMix.musicVolumeDb,
        ambienceAssetId: episode.audioMix.ambienceAssetId,
        ambienceVolumeDb: episode.audioMix.ambienceVolumeDb,
        ducking: episode.audioMix.ducking,
      },
      transitions: "",
    },
    finalArtifact: episode.exportAssetId
      ? {
          id: `final:${episode.id}`,
          type: "video",
          role: "final",
          prompt: "",
          negativePrompt: "",
          providerId: null,
          modelId: null,
          parameters: {},
          references: [],
          result: {
            assetId: episode.exportAssetId,
            width: null,
            height: null,
            durationSeconds: Math.round(durationSeconds),
          },
          status: "succeeded",
          attempts: [],
          createdAt: null,
          updatedAt: episode.updatedAt,
        }
      : null,
    exportManifestId: episode.exportManifestId,
  };
}

function toShotNode(
  shot: DramaShot,
  index: number,
  entityById: Map<string, DramaEntity>,
): ShotNode {
  const references: ArtifactReference[] = (shot.entityReferences ?? [])
    .map((reference): ArtifactReference | null => {
      const entity = entityById.get(reference.entityId);
      if (!entity) return null;
      return {
        assetId: entity.primaryAssetId ?? entity.id,
        role:
          entity.kind === "location"
            ? ("location" as const)
            : entity.kind === "prop"
              ? ("prop" as const)
              : entity.kind === "costume"
                ? ("costume" as const)
                : entity.kind === "style"
                  ? ("style" as const)
                  : ("character" as const),
        note: reference.role,
      };
    })
    .filter((item): item is ArtifactReference => item !== null);

  const artifacts = shotArtifactSlots.map((slot) => {
    const assetId = shot[slot.assetKey] as string | null;
    return {
      id: `${shot.id}:${slot.role}`,
      type: slot.type,
      role: slot.role,
      prompt: shot.promptOverrides?.[slot.promptKey] ?? "",
      negativePrompt: "",
      providerId: null,
      modelId: null,
      parameters: {},
      references,
      result: assetId
        ? {
            assetId,
            width: null,
            height: null,
            durationSeconds: null,
          }
        : null,
      status: assetId ? "succeeded" : "idle",
      attempts: [],
      createdAt: null,
      updatedAt: shot.updatedAt,
    } as MediaArtifact;
  });

  return {
    id: shot.id,
    index: index + 1,
    sceneId: shot.sceneId,
    title: shot.title,
    description: shot.description,
    durationSeconds: shot.durationSeconds,
    status: shot.status,
    camera: {
      shotSize: shot.direction.shotSize,
      angle: shot.direction.cameraAngle,
      movement: shot.direction.cameraMovement,
      lens: shot.direction.lens,
      composition: shot.direction.composition,
      lighting: shot.direction.lighting,
    },
    performance: {
      action: shot.direction.performanceAction,
      expression: shot.direction.expression,
      blocking: shot.direction.blocking,
    },
    sound: {
      dialogue: parseDialogue(shot.dialogue),
      ambience: shot.direction.sound,
      sfx: "",
    },
    transition: shot.direction.transition,
    characterIds: (shot.entityReferences ?? [])
      .filter((reference) => {
        const entity = entityById.get(reference.entityId);
        return entity?.kind === "character";
      })
      .map((reference) => reference.entityId),
    propIds: (shot.entityReferences ?? [])
      .filter((reference) => {
        const entity = entityById.get(reference.entityId);
        return entity?.kind === "prop";
      })
      .map((reference) => reference.entityId),
    locationId:
      (shot.entityReferences ?? []).find((reference) => {
        const entity = entityById.get(reference.entityId);
        return entity?.kind === "location";
      })?.entityId ?? null,
    continuityNotes: shot.direction.referenceNotes
      ? [shot.direction.referenceNotes]
      : [],
    artifacts,
  };
}

function parseDialogue(dialogue: string): DialogueLine[] {
  if (!dialogue.trim()) return [];
  return dialogue
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^([^：:]{1,20})[：:]\s*(.+)$/);
      return match
        ? { speaker: match[1], text: match[2], delivery: "" }
        : { speaker: "", text: line, delivery: "" };
    });
}

function planStep(
  id: string,
  title: string,
  done: boolean,
): AgentPlanStep {
  return {
    id,
    title,
    stage: id,
    status: done ? "done" : "pending",
    targetIds: [],
    note: "",
  };
}

function calculateRevision(
  documents: DramaDocument[],
  episodes: DramaEpisode[],
) {
  return (
    documents.reduce((total, document) => total + document.version, 0) +
    episodes.reduce(
      (total, episode) =>
        total +
        episode.scenes.flatMap((scene) => scene.shots).filter(
          (shot) => shot.status !== "planned",
        ).length,
      0,
    )
  );
}

function buildHistory(
  documents: DramaDocument[],
  episodes: DramaEpisode[],
): DramaEvent[] {
  const events: DramaEvent[] = [];
  for (const document of documents) {
    events.push({
      id: `document:${document.id}:${document.version}`,
      at: document.updatedAt,
      type: "script.version",
      targetId: document.id,
      summary: `${document.title} v${document.version} · ${document.status}`,
      actor: "agent",
    });
  }
  for (const episode of episodes) {
    for (const scene of episode.scenes) {
      for (const shot of scene.shots) {
        for (const event of shot.statusHistory ?? []) {
          events.push({
            id: event.id,
            at: event.createdAt,
            type: "shot.status",
            targetId: shot.id,
            summary: `${shot.title}: ${event.fromStatus} → ${event.toStatus}`,
            actor: event.reviewer,
          });
        }
      }
    }
  }
  return events.sort((left, right) => left.at.localeCompare(right.at));
}

function parseBrief(content: string) {
  const result: Record<string, string> = {};
  let heading = "";
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.length <= 14 && !/[，。；,.!?！？]/.test(line)) {
      heading = line;
      result[heading] = result[heading] ?? "";
      continue;
    }
    const key = heading || "supplement";
    result[key] = result[key] ? `${result[key]}\n${line}` : line;
  }
  return result;
}
