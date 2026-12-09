"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

type DemoUiState = {
  view: "table" | "grid";
  scenario: "normal" | "failure" | "slow";
  setScenario: (scenario: "normal" | "failure" | "slow") => void;
  setView: (view: "table" | "grid") => void;
};
export const useDemoUi = create<DemoUiState>()(
  persist(
    (set) => ({
      view: "table",
      scenario: "normal",
      setView: (view) => set({ view }),
      setScenario: (scenario) => set({ scenario }),
    }),
    {
      name: "data-platform.demo.ui",
      skipHydration: true,
    },
  ),
);
