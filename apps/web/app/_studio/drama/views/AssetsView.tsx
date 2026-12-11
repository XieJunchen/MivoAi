"use client";

import {
  ImageIcon,
  LoaderCircle,
  Save,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  bindDramaEntityAsset,
  saveDramaEntityPrompt,
} from "../../../_features/drama/api";
import type { DramaEntity, DramaEntityKind } from "../../../_features/drama/types";
import { useDramaAssets } from "../../../_features/drama/useDramaAssets";
import { mediaAssetUrl } from "../../../_features/media/api";
import {
  loadSpeechVoices,
  synthesizeSpeech,
} from "../../../_features/media/processingApi";
import {
  modelDefaults,
  promptKeyOf,
  useMediaTask,
} from "../../../_features/media/useMediaTask";
import { useModelSettings } from "../../../_features/models/useModelSettings";
import type { StudioViewProps } from "../DramaStudio";

const kindLabels: Record<DramaEntityKind, string> = {
  character: "角色",
  location: "场景",
  prop: "道具",
  costume: "服装",
  style: "风格",
};

const slotDefinitions: Record<DramaEntityKind, Array<{ id: string; label: string }>> = {
  character: [{ id: "character_sheet", label: "角色设定总表" }],
  location: [
    { id: "master", label: "总场景" },
    { id: "interior", label: "内景" },
    { id: "exterior", label: "外景" },
  ],
  prop: [{ id: "hero", label: "主视觉" }],
  costume: [
    { id: "front", label: "正面" },
    { id: "back", label: "背面" },
  ],
  style: [{ id: "moodboard", label: "风格板" }],
};

export function AssetsView({
  project,
  document: doc,
  entities,
  entityId,
  onEntity,
  onAskAgent,
  refreshToken,
}: StudioViewProps) {
  const assets = doc.assets;
  const [kindFilter, setKindFilter] = useState<"all" | DramaEntityKind>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "draft" | "ready" | "locked"
  >("all");
  const sections = [
    { kind: "character" as const, label: "角色", nodes: assets.characters },
    { kind: "location" as const, label: "场景", nodes: assets.locations },
    { kind: "prop" as const, label: "道具", nodes: assets.props },
    { kind: "costume" as const, label: "服装", nodes: assets.costumes },
    { kind: "style" as const, label: "风格", nodes: assets.styles },
  ];
  const statusOf = (node: (typeof assets.characters)[number]) =>
    node.status === "locked"
      ? ("locked" as const)
      : node.primaryArtifact
        ? ("ready" as const)
        : ("draft" as const);
  const visibleSections = sections
    .filter((section) => kindFilter === "all" || section.kind === kindFilter)
    .map((section) => ({
      ...section,
      nodes: section.nodes.filter(
        (node) => statusFilter === "all" || statusOf(node) === statusFilter,
      ),
    }))
    .filter((section) => section.nodes.length > 0);
  const entity = entityId
    ? entities.find((item) => item.id === entityId) ?? null
    : null;

  if (!entities.length) {
    return (
      <section className="drs-empty">
        <ImageIcon size={26} />
        <h2>还没有资产</h2>
        <p>让 Agent 从剧本里解析出角色、场景和道具，并生成对应的设定图。</p>
        <button
          type="button"
          className="drs-btn is-primary"
          onClick={() =>
            onAskAgent(
              "请从已确认的剧本里解析出角色、场景和道具，并为每个资产生成设定图。",
            )
          }
        >
          <Sparkles size={15} /> 让 Agent 建资产
        </button>
      </section>
    );
  }

  return (
    <>
      <header className="drs-head">
        <div>
          <h2>资产</h2>
          <p>{entities.length} 个资产，点任意卡片在下方编辑和生成。</p>
        </div>
        <div>
          <button
            type="button"
            className="drs-btn is-primary"
            onClick={() =>
              onAskAgent("请为所有还没有设定图的资产生成画面，保持全剧风格一致。")
            }
          >
            <Sparkles size={14} /> 批量生成资产
          </button>
        </div>
      </header>

      <div className="drs-chips">
        <button
          type="button"
          className={`drs-chip${kindFilter === "all" ? " active" : ""}`}
          onClick={() => setKindFilter("all")}
        >
          全部 {entities.length}
        </button>
        {sections
          .filter((section) => section.nodes.length > 0)
          .map((section) => (
            <button
              key={section.kind}
              type="button"
              className={`drs-chip${kindFilter === section.kind ? " active" : ""}`}
              onClick={() => setKindFilter(section.kind)}
            >
              {section.label} {section.nodes.length}
            </button>
          ))}
      </div>

      <div className="drs-chips">
        {(
          [
            ["all", "全部状态"],
            ["draft", "待成稿"],
            ["ready", "已出图"],
            ["locked", "已锁定"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`drs-chip${statusFilter === value ? " active" : ""}`}
            onClick={() => setStatusFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {visibleSections.map(
        (section) =>
          section.nodes.length > 0 && (
            <section key={section.kind} className="drs-section">
              <h3>
                {section.label}
                <span>{section.nodes.length}</span>
              </h3>
              <div className="drs-grid">
                {section.nodes.map((node) => {
                  const match = entities.find((entry) => entry.name === node.name);
                  return (
                    <article
                      key={node.name}
                      className="drs-card"
                      onClick={() => match && onEntity(match.id)}
                      style={{ cursor: "pointer" }}
                    >
                      <div className="drs-media">
                        {node.primaryArtifact?.result?.assetId ? (
                          <img
                            src={mediaAssetUrl(node.primaryArtifact.result.assetId)}
                            alt=""
                          />
                        ) : (
                          <span>待生成</span>
                        )}
                        {node.slots.filter((slot) => slot.result).length > 0 && (
                          <span className="drs-media-badge">
                            {node.slots.filter((slot) => slot.result).length} 张设定图
                          </span>
                        )}
                      </div>
                      <div className="drs-card-body">
                        <div className="drs-card-title">
                          <strong>{node.name}</strong>
                          <span className={`drs-status is-${statusOf(node)}`}>
                            {statusOf(node) === "locked"
                              ? "已锁定"
                              : statusOf(node) === "ready"
                                ? "已出图"
                                : "待成稿"}
                          </span>
                        </div>
                        <small>
                          {section.label}
                          {node.voice ? ` · 音色 ${node.voice.name}` : ""}
                        </small>
                        <div className="drs-card-actions">
                          <button
                            type="button"
                            className="drs-btn is-small"
                            onClick={(event) => {
                              event.stopPropagation();
                              onAskAgent(
                                `请为${section.label}「${node.name}」生成设定图，保持全剧风格一致。`,
                              );
                            }}
                          >
                            <Sparkles size={13} /> 生成
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ),
      )}

      {!visibleSections.length && (
        <p className="drs-notice">当前筛选下没有资产。</p>
      )}

      {entity && (
        <AssetEditor
          projectId={project.id}
          entity={entity}
          refreshToken={refreshToken}
          onClose={() => onEntity(null)}
        />
      )}
    </>
  );
}

function AssetEditor({
  projectId,
  entity,
  refreshToken,
  onClose,
}: {
  projectId: string;
  entity: DramaEntity;
  refreshToken: number;
  onClose: () => void;
}) {
  const library = useDramaAssets(projectId);
  const models = useModelSettings();
  const generation = useMediaTask();
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [uploadSlotId, setUploadSlotId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [voiceName, setVoiceName] = useState("");
  const [voiceRate, setVoiceRate] = useState(0);
  const [voices, setVoices] = useState<
    Array<{ name: string; culture: string; gender?: string }>
  >([]);
  const [sampleText, setSampleText] = useState("");
  const [sampleUrl, setSampleUrl] = useState("");
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleError, setSampleError] = useState("");
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!refreshToken) return;
    void library.refresh();
    // The token is an explicit Agent mutation signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  useEffect(() => {
    setName(entity.name);
    setDescription(entity.description);
    setVoiceName(entity.voiceName ?? "");
    setVoiceRate(entity.voiceRate ?? 0);
    setSampleText(`你好，我是${entity.name}，这是我的声音示例。`);
    setSampleUrl("");
    setSampleError("");
    setPrompts({});
    setNotice("");
  }, [entity.id]);

  useEffect(() => {
    void loadSpeechVoices()
      .then((result) => setVoices(result.voices))
      .catch(() => setVoices([]));
  }, []);

  const imageModel = useMemo(
    () =>
      models.models.find(
        (model) =>
          model.capabilities.includes("image_generation") &&
          model.integrationStatus === "ready" &&
          model.configured,
      ) ?? null,
    [models.models],
  );
  const slots = slotDefinitions[entity.kind];

  async function saveBasics() {
    const saved = await library.saveEntity(entity.id, {
      name,
      description,
      status: entity.status,
      primaryAssetId: entity.primaryAssetId,
      referenceAssetIds: entity.referenceAssetIds,
      assetSlots: entity.assetSlots,
      profile: entity.profile,
      voiceName: voiceName || null,
      voiceRate,
    });
    setNotice(saved ? "已保存" : library.notice || "保存失败");
  }

  async function generateSample() {
    if (!voiceName || sampleBusy) return;
    setSampleBusy(true);
    setSampleError("");
    try {
      const result = await synthesizeSpeech(
        sampleText.trim() || `你好，我是${entity.name}。`,
        voiceName,
        voiceRate,
      );
      setSampleUrl(mediaAssetUrl(result.assetId));
    } catch (error) {
      setSampleError((error as Error).message);
    } finally {
      setSampleBusy(false);
    }
  }

  async function generateSlot(slotId: string, slotLabel: string) {
    if (!imageModel) {
      setNotice("模型中心没有可用的图片模型");
      return;
    }
    const prompt =
      prompts[slotId]?.trim() ||
      entity.assetPrompts?.[slotId] ||
      `为${kindLabels[entity.kind]}「${entity.name}」生成${slotLabel}。${entity.description}`;
    await saveDramaEntityPrompt(entity.id, slotId, prompt);
    const assetId = await generation.run(`slot-${slotId}`, {
      providerId: imageModel.providerId,
      modelId: imageModel.id,
      taskType: "image_generation",
      prompt,
      parameters: {
        ...modelDefaults(imageModel),
        [promptKeyOf(imageModel)]: prompt,
      },
    });
    if (!assetId) return;
    await bindDramaEntityAsset(entity.id, slotId, assetId);
    await library.refresh();
    setNotice(`${slotLabel}已生成`);
  }

  async function uploadFiles(files: File[]) {
    if (!uploadSlotId || !files.length) return;
    const assetIds = await library.upload(files);
    const assetId = assetIds[0];
    if (!assetId) return;
    await bindDramaEntityAsset(entity.id, uploadSlotId, assetId);
    await library.refresh();
    setNotice("已上传并绑定");
  }

  return (
    <div className="drs-modal-backdrop" role="presentation" onClick={onClose}>
    <section
      className="drs-modal is-editor"
      role="dialog"
      aria-modal="true"
      aria-label={`编辑 ${entity.name}`}
      onClick={(event) => event.stopPropagation()}
    >
      <header>
        <div>
          <h3>编辑 {entity.name}</h3>
          <p>{kindLabels[entity.kind]} · 设定图会作为参考图传给引用它的镜头</p>
        </div>
        <button type="button" aria-label="关闭" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      {(notice || generation.error) && (
        <p className="drs-notice">{generation.error || notice}</p>
      )}
      <div className="drs-card">
        <div className="drs-card-body" style={{ display: "grid", gap: 16 }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 16 }}>
            <label className="drs-field">
              名称
              <input className="drs-input" value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            {entity.kind === "character" && (
              <label className="drs-field">
                音色
                <select
                  className="drs-input"
                  value={voiceName}
                  onChange={(event) => {
                    setVoiceName(event.target.value);
                    setSampleUrl("");
                  }}
                >
                  <option value="">未设置音色</option>
                  {voices.map((voice) => (
                    <option key={voice.name} value={voice.name}>
                      {voice.name}
                      {voice.culture ? ` · ${voice.culture}` : ""}
                      {voice.gender ? ` · ${voice.gender}` : ""}
                    </option>
                  ))}
                  {voiceName && !voices.some((voice) => voice.name === voiceName) && (
                    <option value={voiceName}>{voiceName}</option>
                  )}
                </select>
              </label>
            )}
          </div>
          <label className="drs-field">
            设定描述
            <textarea className="drs-textarea" rows={4} value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>
          {entity.kind === "character" && (
            <div className="drs-voice">
              <label className="drs-field">
                语速 {voiceRate > 0 ? `+${voiceRate}` : voiceRate}%
                <input
                  type="range"
                  min={-50}
                  max={50}
                  step={5}
                  value={voiceRate}
                  onChange={(event) => setVoiceRate(Number(event.target.value))}
                />
              </label>
              <label className="drs-field">
                示例文本
                <input
                  className="drs-input"
                  value={sampleText}
                  placeholder="输入用来试听的台词"
                  onChange={(event) => setSampleText(event.target.value)}
                />
              </label>
              <div className="drs-card-actions">
                <button
                  type="button"
                  className="drs-btn is-small"
                  disabled={!voiceName || sampleBusy}
                  onClick={() => void generateSample()}
                >
                  {sampleBusy ? (
                    <LoaderCircle className="spin" size={13} />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  {sampleBusy ? "生成中…" : "生成示例语音"}
                </button>
              </div>
              {sampleError && <p className="drs-notice">{sampleError}</p>}
              {sampleUrl && (
                <audio controls src={sampleUrl} style={{ width: "100%" }} />
              )}
            </div>
          )}
          <div className="drs-card-actions">
            <button type="button" className="drs-btn is-primary" disabled={library.saving} onClick={() => void saveBasics()}>
              <Save size={14} /> 保存
            </button>
          </div>
        </div>
      </div>

      <div className="drs-grid">
        {slots.map((slot) => {
          const assetId = entity.assetSlots?.[slot.id] ?? entity.primaryAssetId;
          const busy = generation.busyKey === `slot-${slot.id}`;
          return (
            <article key={slot.id} className="drs-card">
              <div className="drs-media">
                {assetId ? (
                  <img src={mediaAssetUrl(assetId)} alt="" />
                ) : (
                  <span>待生成</span>
                )}
              </div>
              <div className="drs-card-body">
                <strong>{slot.label}</strong>
                <textarea
                  className="drs-textarea"
                  rows={2}
                  value={prompts[slot.id] ?? entity.assetPrompts?.[slot.id] ?? ""}
                  placeholder={`描述这张${slot.label}要呈现的内容`}
                  onChange={(event) =>
                    setPrompts((current) => ({ ...current, [slot.id]: event.target.value }))
                  }
                />
                <div className="drs-card-actions">
                  <button
                    type="button"
                    className="drs-btn is-small is-primary"
                    disabled={busy || !imageModel}
                    onClick={() => void generateSlot(slot.id, slot.label)}
                  >
                    {busy ? (
                      <LoaderCircle className="spin" size={13} />
                    ) : (
                      <Sparkles size={13} />
                    )}
                    {busy ? `生成中 ${Math.round(generation.progress)}%` : assetId ? "重新生成" : "生成"}
                  </button>
                  <button
                    type="button"
                    className="drs-btn is-small"
                    onClick={() => {
                      setUploadSlotId(slot.id);
                      uploadRef.current?.click();
                    }}
                  >
                    <Upload size={13} /> 上传
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      <input
        ref={uploadRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void uploadFiles(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </section>
    </div>
  );
}
