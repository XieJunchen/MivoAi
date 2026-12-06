"use client";

import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "../../../shared/api/http";
import {
  loadDramaDocuments,
  loadDramaEntities,
  loadDramaProduction,
} from "./api";
import type { DramaDocument, DramaEntity, DramaEpisode } from "./types";

export function useCanvasProduction(projectId: string) {
  const [documents, setDocuments] = useState<DramaDocument[]>([]);
  const [episodes, setEpisodes] = useState<DramaEpisode[]>([]);
  const [entities, setEntities] = useState<DramaEntity[]>([]);
  const [notice, setNotice] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);
  const refresh = useCallback(() => setRefreshToken((token) => token + 1), []);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      loadDramaDocuments(projectId),
      loadDramaProduction(projectId),
      loadDramaEntities(projectId),
    ]).then(([docs, production, assets]) => {
      if (!active) return;
      if (docs.status === "fulfilled") setDocuments(docs.value);
      if (production.status === "fulfilled") setEpisodes(production.value);
      if (assets.status === "fulfilled") setEntities(assets.value);
      const failures = [docs, production, assets].filter(
        (result) => result.status === "rejected",
      );
      setNotice(failures.length ? errorMessage(failures[0].reason) : "");
    });
    return () => {
      active = false;
    };
  }, [projectId, refreshToken]);

  return { documents, episodes, entities, notice, refresh };
}
