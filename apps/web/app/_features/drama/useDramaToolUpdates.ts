"use client";

import { useEffect, useRef } from "react";

type ToolMessage = {
  toolCalls?: readonly { id: string; name: string; status: string }[];
};

const mutatingDramaTools = new Set([
  "zaojing_update_drama_canvas",
  "zaojing_generate_media",
  "zaojing_synthesize_speech",
  "zaojing_process_media",
  "zaojing_save_drama_draft",
  "zaojing_plan_drama_episodes",
  "zaojing_plan_drama_shots",
  "zaojing_plan_drama_assets",
  "zaojing_bind_drama_asset",
  "zaojing_update_drama_asset_candidate",
  "zaojing_create_drama_production_run",
  "zaojing_plan_drama_production_run",
  "zaojing_start_drama_production_run",
  "zaojing_retry_drama_production_failures",
  "zaojing_cancel_drama_production_run",
  "zaojing_review_drama_stage",
  "zaojing_retry_media_tasks",
  "zaojing_render_episode",
]);

export function useDramaToolUpdates(
  messages: readonly ToolMessage[],
  onWorkspaceChanged: () => void,
) {
  const observed = useRef(new Set<string>());
  useEffect(() => {
    let changed = false;
    for (const message of messages) {
      for (const call of message.toolCalls ?? []) {
        if (
          call.status !== "completed" ||
          !mutatingDramaTools.has(call.name) ||
          observed.current.has(call.id)
        )
          continue;
        observed.current.add(call.id);
        changed = true;
      }
    }
    if (changed) onWorkspaceChanged();
  }, [messages, onWorkspaceChanged]);
}
