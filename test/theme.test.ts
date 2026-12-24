import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox } from "./harness.ts";

const CSS = ":root{--ink:#0b0c10;--fore:#eceef3;--live:#4fb3ff;--rain:linear-gradient(90deg,#ff5f6d,#ffb347)}.a{color:#fff;background:#1b1e27;border:1px solid #4fb3ff52;box-shadow:0 0 9px #000}@media (min-width:1px){.b{fill:#54d68a}}.face .eyes{fill:#0b0d14}.c{mask:linear-gradient(#000 0 0);-webkit-mask:linear-gradient(#000 0 0)}";

test("a theme recolours what it names and all that follows from it, refuses what cannot be read, and without one nothing changes", () => {
  const s = sandbox("twin-theme-");
  try {
    const read = (theme: string | null) => {
      if (theme !== null) s.write("profile/theme.json", theme);
      const code = `import { readTheme } from "./lib/theme.ts"; const { theme, bad } = readTheme(); console.log(JSON.stringify({ bad, isLight: theme?.isLight ?? null, css: theme?.recolour(${JSON.stringify(CSS)}) ?? null }));`;
      const r = Bun.spawnSync([process.execPath, "-e", code], { cwd: s.repo, env: { ...process.env, HOME: s.home, TWIN_LANG: "en" } });
      return JSON.parse(r.stdout.toString()) as { bad: string | null; isLight: boolean | null; css: string | null };
    };
    expect(read(null)).toEqual({ bad: null, isLight: null, css: null });
    expect(read("{}").css?.replaceAll(/rgb\(79 179 255\/0?\.32\d?\)/g, "#4fb3ff52")).toBe(CSS.replace("#fff;", "#ffffff;").replace("#000}", "#000000}"));

    const light = read(JSON.stringify({ ink: "#ffffff", fore: "#1a1a1a", live: "#0a5fb0", late: "#8a4300", rain: ["#112233", "#445566"] }));
    expect(light).toMatchObject({ bad: null, isLight: true });
    expect(light.css).toContain("--ink:#ffffff;--fore:#1a1a1a;--live:#0a5fb0;--rain:linear-gradient(90deg,#112233,#445566)");
    expect(light.css).toContain("rgb(10 95 176/0.32");
    expect(light.css).toContain(".face .eyes{fill:#0b0d14}");
    expect(light.css).toContain(".c{mask:linear-gradient(#000 0 0);-webkit-mask:linear-gradient(#000 0 0)}");
    expect(light.css).toContain(".b{fill:#54d68a}");
    expect(light.css).not.toContain("#1b1e27");

    const example = /```json\n(\{ "ink"[^\n]+)\n```/.exec(readFileSync(join(import.meta.dir, "../.claude/skills/mod/reference.md"), "utf8"))?.[1] ?? "";
    expect(read(example)).toMatchObject({ bad: null, isLight: true });
    for (const [ink, fore] of [["#f6f1e7", "#2a241c"], ["#ffffff", "#000000"], ["#ffe9f2", "#3b0a22"], ["#101820", "#f2f2f2"]]) expect(read(JSON.stringify({ ink, fore })).bad).toBeNull();
    expect(read(JSON.stringify({ ink: "#f6f1e7", fore: "#2a241c", live: "#4fb3ff" })).bad).toStartWith("ink cannot be read on live: #f6f1e7 on #4fb3ff");

    expect(read(JSON.stringify({ ink: "#ffffff", fore: "#767676" })).bad).toStartWith("ink and fore are too close (4.5)");
    expect(read(JSON.stringify({ mut: "#3a3d45" })).bad).toStartWith("mut cannot be read on ink: #3a3d45 on #0b0c10 is 1.8");
    expect(read(JSON.stringify({ ink: "red" })).bad).toBe("ink must be a colour like #rrggbb");
    expect(read("{").bad).toBe("is not JSON");
    expect(s.twin(["page", "try"], "", { TWIN_LANG: "en" }).out).toContain("profile/theme.json: is not JSON");
  } finally {
    s.remove();
  }
}, 30_000);
