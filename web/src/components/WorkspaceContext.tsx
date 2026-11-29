"use client";

import { createContext, useContext } from "react";
import type { Me } from "@/lib/api";

export interface WorkspaceCtx {
  me: Me;
  wsId: string;
  setWsId: (id: string) => void;
  refreshMe: () => Promise<void>;
}

export const WorkspaceContext = createContext<WorkspaceCtx | null>(null);

export function useWorkspace(): WorkspaceCtx {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside the app shell");
  return ctx;
}
