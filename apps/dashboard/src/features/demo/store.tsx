"use client";

import { z } from "zod";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { notify } from "@/lib/notifications";
import {
  allSections,
  seedDemoState,
  type DemoItem,
  type DemoSection,
  type DemoState,
} from "./model";

const storageKey = "data-platform.demo.v1";
const storedStateSchema = z.object({
  version: z.literal(1),
  workspaces: z.array(z.object({ id: z.string(), name: z.string() })),
  activeWorkspaceId: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      workspaceId: z.string(),
      section: z.enum(allSections as [DemoSection, ...DemoSection[]]),
      name: z.string(),
      description: z.string(),
      status: z.enum([
        "active",
        "pending",
        "paused",
        "failed",
        "completed",
        "running",
      ]),
      createdAt: z.string(),
      updatedAt: z.string(),
      details: z.string().optional(),
    }),
  ),
  notices: z.array(
    z.object({
      id: z.string(),
      workspaceId: z.string(),
      title: z.string(),
      section: z.enum(allSections as [DemoSection, ...DemoSection[]]),
      read: z.boolean(),
      createdAt: z.string(),
    }),
  ),
  audit: z.array(
    z.object({
      id: z.string(),
      action: z.string(),
      resource: z.string(),
      workspaceId: z.string(),
      createdAt: z.string(),
    }),
  ),
  messages: z.array(
    z.object({
      id: z.string(),
      workspaceId: z.string(),
      role: z.enum(["user", "assistant"]),
      content: z.string(),
      createdAt: z.string(),
    }),
  ),
});
type DemoContextValue = {
  state: DemoState;
  setWorkspace: (id: string) => void;
  createWorkspace: (name: string) => void;
  upsert: (
    item: Pick<DemoItem, "section" | "name" | "description"> & {
      id?: string;
      details?: string;
      status?: DemoItem["status"];
    },
  ) => void;
  remove: (id: string) => void;
  setStatus: (id: string, status: DemoItem["status"]) => void;
  markNoticesRead: () => void;
  setNoticeRead: (id: string, read: boolean) => void;
  removeNotice: (id: string) => void;
  addMessage: (role: "user" | "assistant", content: string) => void;
  reset: () => void;
};
const DemoContext = createContext<DemoContextValue | null>(null);
const now = () => new Date().toISOString();
const newId = () => crypto.randomUUID();
function record(
  state: DemoState,
  action: string,
  resource: string,
  section: DemoSection,
): DemoState {
  return {
    ...state,
    notices: [
      {
        id: newId(),
        workspaceId: state.activeWorkspaceId,
        title: `${action}: ${resource}`,
        section,
        read: false,
        createdAt: now(),
      },
      ...state.notices,
    ].slice(0, 100),
    audit: [
      {
        id: newId(),
        action,
        resource,
        workspaceId: state.activeWorkspaceId,
        createdAt: now(),
      },
      ...state.audit,
    ].slice(0, 250),
  };
}
export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(seedDemoState);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = storedStateSchema.safeParse(JSON.parse(stored));
        if (
          parsed.success &&
          parsed.data.workspaces.some(
            (workspace) => workspace.id === parsed.data.activeWorkspaceId,
          )
        )
          setState(parsed.data);
      }
    } catch {
      notify.warning("Demonstration data could not be restored.");
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        notify.error("Demonstration data could not be saved.");
      }
    }
  }, [state, loaded]);
  const value: DemoContextValue = {
    state,
    setWorkspace: (id) =>
      setState((current) =>
        current.workspaces.some((workspace) => workspace.id === id)
          ? { ...current, activeWorkspaceId: id }
          : current,
      ),
    createWorkspace: (name) =>
      setState((current) => {
        const id = newId();
        return {
          ...current,
          workspaces: [...current.workspaces, { id, name }],
          activeWorkspaceId: id,
        };
      }),
    upsert: (input) =>
      setState((current) => {
        const existing = current.items.find(
          (item) =>
            item.id === input.id &&
            item.workspaceId === current.activeWorkspaceId,
        );
        const item: DemoItem = {
          id: existing?.id ?? newId(),
          workspaceId: current.activeWorkspaceId,
          section: input.section,
          name: input.name.trim(),
          description: input.description.trim(),
          details: input.details ?? existing?.details,
          status: input.status ?? existing?.status ?? "active",
          createdAt: existing?.createdAt ?? now(),
          updatedAt: now(),
        };
        return record(
          {
            ...current,
            items: existing
              ? current.items.map((row) => (row.id === item.id ? item : row))
              : [...current.items, item],
          },
          existing ? "Updated" : "Created",
          item.name,
          item.section,
        );
      }),
    remove: (id) =>
      setState((current) => {
        const item = current.items.find(
          (row) =>
            row.id === id && row.workspaceId === current.activeWorkspaceId,
        );
        return item
          ? record(
              {
                ...current,
                items: current.items.filter((row) => row.id !== id),
              },
              "Deleted",
              item.name,
              item.section,
            )
          : current;
      }),
    setStatus: (id, status) =>
      setState((current) => {
        const item = current.items.find(
          (row) =>
            row.id === id && row.workspaceId === current.activeWorkspaceId,
        );
        return item
          ? record(
              {
                ...current,
                items: current.items.map((row) =>
                  row.id === id ? { ...row, status, updatedAt: now() } : row,
                ),
              },
              status === "active"
                ? "Activated"
                : status === "paused"
                  ? "Paused"
                  : "Changed status",
              item.name,
              item.section,
            )
          : current;
      }),
    markNoticesRead: () =>
      setState((current) => ({
        ...current,
        notices: current.notices.map((notice) =>
          notice.workspaceId === current.activeWorkspaceId
            ? { ...notice, read: true }
            : notice,
        ),
      })),
    setNoticeRead: (id, read) =>
      setState((current) => ({
        ...current,
        notices: current.notices.map((notice) =>
          notice.id === id && notice.workspaceId === current.activeWorkspaceId
            ? { ...notice, read }
            : notice,
        ),
      })),
    removeNotice: (id) =>
      setState((current) => ({
        ...current,
        notices: current.notices.filter(
          (notice) =>
            notice.id !== id ||
            notice.workspaceId !== current.activeWorkspaceId,
        ),
      })),
    addMessage: (role, content) =>
      setState((current) => ({
        ...current,
        messages: [
          ...current.messages,
          {
            id: newId(),
            workspaceId: current.activeWorkspaceId,
            role,
            content,
            createdAt: now(),
          },
        ],
      })),
    reset: () => {
      setState(seedDemoState);
      try {
        localStorage.removeItem(storageKey);
      } catch {
        /* state remains reset in memory */
      }
    },
  };
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
export function useDemo() {
  const context = useContext(DemoContext);
  if (!context) throw new Error("DemoProvider missing");
  return context;
}
