"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, errorMessage } from "../../../shared/api/http";
import { loadDramaCanvas, saveDramaCanvas } from "./api";
import { withProductionStages, type CanvasSnapshot } from "./canvas";

type CanvasState =
  | { kind: "loading" | "ready" | "saving" }
  | { kind: "loadError" | "saveError" | "conflict"; message: string };
type LayoutPatch = Partial<
  Pick<CanvasSnapshot, "nodes" | "edges" | "viewport">
>;

export function useDramaCanvas(projectId: string) {
  const [snapshot, setSnapshot] = useState<CanvasSnapshot>();
  const [state, setState] = useState<CanvasState>({ kind: "loading" });
  const stateRef = useRef<CanvasState>(state);
  stateRef.current = state;
  const [loadAttempt, setLoadAttempt] = useState(0);
  const latest = useRef<CanvasSnapshot | undefined>(undefined);
  const pending = useRef<CanvasSnapshot | undefined>(undefined);
  const running = useRef(false);
  const revision = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const controller = new AbortController();
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    loadDramaCanvas(projectId, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        const layout = withProductionStages(data);
        revision.current = data.revision;
        latest.current = layout;
        setSnapshot(layout);
        setState({ kind: "ready" });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ kind: "loadError", message: errorMessage(error) });
        }
      },
    );
    return () => {
      controller.abort();
      const queued = pending.current;
      if (queued && !running.current && stateRef.current.kind !== "conflict") {
        void saveDramaCanvas(projectId, {
          ...queued,
          revision: revision.current,
        }).catch(() => undefined);
      }
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = undefined;
    };
  }, [projectId, loadAttempt]);

  const unsaved =
    state.kind === "saving" ||
    state.kind === "saveError" ||
    state.kind === "conflict";
  useEffect(() => {
    if (!unsaved) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [unsaved]);

  async function savePending() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    if (running.current || !pending.current || state.kind === "conflict")
      return;
    running.current = true;
    setState({ kind: "saving" });
    try {
      while (pending.current) {
        const next: CanvasSnapshot = pending.current;
        const saved = await saveDramaCanvas(projectId, {
          ...next,
          revision: revision.current,
        });
        revision.current = saved.revision;
        if (pending.current === next) pending.current = undefined;
      }
      setState({ kind: "ready" });
    } catch (error) {
      setState({
        kind:
          error instanceof ApiError && error.status === 409
            ? "conflict"
            : "saveError",
        message: errorMessage(error),
      });
    } finally {
      running.current = false;
    }
  }

  function commit(patch: LayoutPatch) {
    if (!latest.current || state.kind === "conflict") return;
    const merged = { ...latest.current, ...patch };
    const seenConnections = new Set<string>();
    const edges = merged.edges.filter((edge) => {
      const connection = `${edge.source}\u0000${edge.target}`;
      if (seenConnections.has(connection)) return false;
      seenConnections.add(connection);
      return true;
    });
    const next = edges.length === merged.edges.length ? merged : { ...merged, edges };
    latest.current = next;
    pending.current = next;
    setSnapshot(next);
    setState({ kind: "saving" });
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = undefined;
      void savePending();
    }, 450);
  }

  function reload(options: { discardLocalChanges?: boolean } = {}) {
    if (
      !options.discardLocalChanges &&
      (pending.current || running.current || unsaved)
    ) {
      setState({
        kind: "conflict",
        message: "画布已有未保存的本地修改。Agent 已更新服务端画布，请重载以查看最新内容。",
      });
      return;
    }
    pending.current = undefined;
    latest.current = undefined;
    setSnapshot(undefined);
    setState({ kind: "loading" });
    setLoadAttempt((attempt) => attempt + 1);
  }

  return { snapshot, state, unsaved, commit, savePending, reload };
}
