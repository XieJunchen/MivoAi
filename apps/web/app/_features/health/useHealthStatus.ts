"use client";

import { useSyncExternalStore } from "react";
import { loadHealth } from "./api";
import type { Health } from "./types";

let health: Health | null = null;
let pollTimer: number | null = null;
let activeRequest: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: Health | null) {
  health = next;
  for (const listener of listeners) listener();
}

function refresh() {
  if (activeRequest) return activeRequest;
  activeRequest = loadHealth()
    .then(publish)
    .catch(() => publish(null))
    .finally(() => {
      activeRequest = null;
    });
  return activeRequest;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refresh();
    pollTimer = window.setInterval(() => void refresh(), 5000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };
}

function snapshot() {
  return health;
}

export function useHealthStatus() {
  const health = useSyncExternalStore(subscribe, snapshot, () => null);

  return {
    health,
    connected: health?.status === "ok" && health.app_server.running,
    accountAuthenticated: health?.app_server.authenticated ?? false,
  };
}
