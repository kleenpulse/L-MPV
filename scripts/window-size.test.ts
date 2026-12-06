// The window size setting's wording (src/utils/windowSizeText.ts) covers every mode in both languages.
import { describe, expect, test } from "bun:test";
import { DEFAULT_WINDOW_SIZE_MODE } from "../src/utils/windowMemory";

describe("window size", () => {
  test("keeps the user's size by default", () => {
    expect(DEFAULT_WINDOW_SIZE_MODE).toBe("remember");
  });

  test("every mode has a name and a hint in English and Russian", async () => {
    const text = await Bun.file(new URL("../src/utils/windowSizeText.ts", import.meta.url)).text();
    for (const lang of ["en", "ru"]) {
      const block = text.slice(text.indexOf(`  ${lang}: {`));
      for (const mode of ["remember", "fit"]) {
        expect(block).toMatch(new RegExp(`${mode}: "[^"]+"`));
      }
    }
  });
});
