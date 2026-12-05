// Engine download stages: every step the Rust downloader sends must be worded
// in both languages, never falling back to the backend's (Russian) log text.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describeDownloadStage } from "../src/components/upscale/downloadStage";
import type { DownloadProgressPayload, DownloadStep } from "../src/components/upscale/types";
import { en } from "../src/i18n/locales/en";
import { ru } from "../src/i18n/locales/ru";

const downloader = readFileSync(
  join(import.meta.dir, "../src-tauri/src/upscale/downloader.rs"),
  "utf8",
);

/** Every `DownloadStep::new("action", "component", i, n)` in the downloader. */
const sentSteps = [...downloader.matchAll(/DownloadStep::new\("(\w+)",\s*(?:"(\w+)"|&engine),\s*(\w+),\s*(\w+)\)/g)].map(
  ([, action, component]) => ({ action, component: component ?? "engine" }),
);

const payload = (step: DownloadStep | null, stage = "Скачивание (лог)"): DownloadProgressPayload => ({
  engine: "TensorRT",
  stage,
  percent: 0,
  downloaded_bytes: 0,
  total_bytes: 0,
  is_finished: false,
  step,
});

describe("download stages", () => {
  test("the downloader sends steps for every stage", () => {
    expect(sentSteps.length).toBeGreaterThanOrEqual(15);
    expect(downloader).not.toContain('"Скачивание базовых библиотек aji (1/3)..."');
  });

  for (const [name, dict] of [["en", en], ["ru", ru]] as const) {
    test(`${name}: every step the downloader sends is worded`, () => {
      const t = dict.settings.upscaling.downloadStage;
      for (const { action, component } of sentSteps) {
        const engine = component === "engine" ? "TensorRT" : component;
        const text = describeDownloadStage(
          payload({ action: action as DownloadStep["action"], component: engine, index: 1, count: 4, arch: "sm75", gpu: "Quadro RTX 3000" }),
          t,
        );
        expect(text, `${action}/${component}`).toBeTruthy();
        expect(text, `${action}/${component} fell back to the log text`).not.toBe("Скачивание (лог)");
        // An unmapped component would be passed through under its raw code.
        if (action === "download") expect(text, `${component} is not mapped`).not.toBe(t.download(component, 1, 4));
        if (action === "extract") expect(text, `${component} is not mapped`).not.toBe(t.extract(component));
      }
    });
  }

  test("English wording", () => {
    const t = en.settings.upscaling.downloadStage;
    expect(describeDownloadStage(payload({ action: "download", component: "trtRuntime", index: 2, count: 4 }), t)).toBe(
      "Downloading the NVIDIA TensorRT 11 runtime (2/4)…",
    );
    expect(describeDownloadStage(payload({ action: "extract", component: "trtBuilder", index: 4, count: 4, arch: "sm75" }), t)).toBe(
      "Unpacking the TensorRT builder (sm75)…",
    );
    expect(describeDownloadStage(payload({ action: "download", component: "trtBuilder", index: 4, count: 4, arch: "ptx" }), t)).toBe(
      "Downloading the universal TensorRT builder (ptx) (4/4)…",
    );
    expect(
      describeDownloadStage(payload({ action: "done", component: "TensorRT", index: 0, count: 0, arch: "sm75", gpu: "Quadro RTX 3000" }), t),
    ).toBe("TensorRT engine installed for Quadro RTX 3000 (sm75)");
    expect(describeDownloadStage(payload({ action: "done", component: "DirectML", index: 0, count: 0 }), t)).toBe("DirectML engine installed");
  });

  test("events without a step keep the backend text", () => {
    expect(describeDownloadStage(payload(null, "legacy"), en.settings.upscaling.downloadStage)).toBe("legacy");
    expect(describeDownloadStage(null, en.settings.upscaling.downloadStage)).toBeNull();
  });
});
