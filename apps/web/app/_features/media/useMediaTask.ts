"use client";

import { useState } from "react";
import { createMediaTask, pollMediaTask } from "./api";

export type MediaTaskRequest = {
  providerId: string;
  modelId: string;
  taskType: "image_generation" | "video_generation" | "audio_processing";
  prompt: string;
  images?: string[];
  videos?: string[];
  audios?: string[];
  parameters?: Record<string, unknown>;
};

/** Create and poll one generation task, shared by every production surface. */
export function useMediaTask() {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  async function run(key: string, request: MediaTaskRequest) {
    if (busyKey) return null;
    setBusyKey(key);
    setProgress(0);
    setError("");
    const controller = new AbortController();
    try {
      const created = await createMediaTask({
        providerId: request.providerId,
        modelId: request.modelId,
        taskType: request.taskType,
        prompt: request.prompt,
        inputAssetIds: [
          ...(request.images ?? []),
          ...(request.videos ?? []),
          ...(request.audios ?? []),
        ],
        images: request.images ?? [],
        videos: request.videos ?? [],
        audios: request.audios ?? [],
        files: [],
        parameters: request.parameters ?? {},
        clientRequestId: crypto.randomUUID(),
      });
      const completed = await pollMediaTask(
        created.id,
        (task) => setProgress(task.progress ?? 0),
        controller.signal,
      );
      if (completed.status === "failed") {
        throw new Error(completed.errorMessage || "生成失败");
      }
      return completed.resultAssetIds[0] ?? null;
    } catch (caught) {
      setError((caught as Error).message);
      return null;
    } finally {
      setBusyKey(null);
      setProgress(0);
    }
  }

  return { busyKey, progress, error, setError, run };
}

/** Default parameters declared by a model, keyed by its own parameter keys. */
export function modelDefaults(
  model: {
    parameters?: Array<{
      key: string;
      type: string;
      derived?: boolean;
      default?: unknown;
    }>;
  } | null,
) {
  return Object.fromEntries(
    (model?.parameters ?? [])
      .filter(
        (parameter) =>
          parameter.type !== "assets" &&
          !parameter.derived &&
          parameter.default !== undefined,
      )
      .map((parameter) => [parameter.key, parameter.default]),
  );
}

export function promptKeyOf(
  model: {
    parameters?: Array<{ key: string; semanticKey?: string | null }>;
  } | null,
) {
  return (
    model?.parameters?.find(
      (parameter) =>
        parameter.semanticKey === "prompt" || parameter.key === "prompt",
    )?.key ?? "prompt"
  );
}
