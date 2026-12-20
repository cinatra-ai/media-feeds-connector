import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

import { registerMediaFeedsPrimitives } from "../mcp/registry";

// The host reads `cinatra.mcpPrimitivePrefixes` of this manifest to tell which
// connector owns a tool: a tool is owned by a connector when its name starts
// with a prefix the connector declares. The form is a list of non-empty
// strings, in lower case, each ending with an underscore (the host compares
// with "starts with", so a prefix without the underscore would also claim the
// tools of a neighbour). This test pins that every tool this connector
// registers falls under a declared prefix, and that the declaration is well formed.
describe("the tool-name prefix this connector declares in its manifest", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  ) as { cinatra: { mcpPrimitivePrefixes?: unknown } };
  const declared = manifest.cinatra.mcpPrimitivePrefixes;

  function registeredNames(): string[] {
    const names: string[] = [];
    const server = {
      registerTool: (name: string) => {
        names.push(name);
      },
    } as unknown as Parameters<typeof registerMediaFeedsPrimitives>[0];
    registerMediaFeedsPrimitives(server);
    return names;
  }

  it("is a list of non-empty lower-case strings that end with an underscore", () => {
    expect(Array.isArray(declared)).toBe(true);
    const prefixes = declared as unknown[];
    expect(prefixes.length).toBeGreaterThan(0);
    for (const prefix of prefixes) {
      expect(typeof prefix).toBe("string");
      expect(prefix as string).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*_$/);
    }
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it("covers every tool this connector registers", () => {
    const prefixes = declared as string[];
    const names = registeredNames();
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(
        prefixes.some((prefix) => name.startsWith(prefix)),
        `${name} falls under no declared prefix`,
      ).toBe(true);
    }
  });

  it("claims no more than this connector registers", () => {
    const prefixes = declared as string[];
    const names = registeredNames();
    for (const prefix of prefixes) {
      expect(names.some((name) => name.startsWith(prefix))).toBe(true);
    }
  });
});

// cinatra#4515: a registration states whether its tool acts outward on a
// person's behalf. `outward: {}` states that it does, `outward: "none"` that it
// does not (it only reads, or changes only this instance's own records), and no
// field states nothing. This test pins what every tool of this connector
// registers, so a new tool, or a changed statement, shows up here.
describe("what each media feed tool states about acting outward (cinatra#4515)", () => {
  function registeredConfigs(): Map<string, Record<string, unknown>> {
    const configs = new Map<string, Record<string, unknown>>();
    const server = {
      registerTool: (name: string, config: Record<string, unknown>) => {
        configs.set(name, config);
      },
    } as unknown as Parameters<typeof registerMediaFeedsPrimitives>[0];
    registerMediaFeedsPrimitives(server);
    return configs;
  }

  const UNSTATED = "(nothing stated)";
  function statement(config: Record<string, unknown>): unknown {
    return "outward" in config ? config.outward : UNSTATED;
  }

  it("states exactly: none on both tools, and no other tool is registered", () => {
    const stated = Object.fromEntries(
      [...registeredConfigs()].map(([name, config]) => [name, statement(config)]),
    );
    expect(stated).toEqual({
      media_feed_youtube_list: "none",
      media_feed_podcast_list: "none",
    });
  });

  it("states the exact text \"none\" on both tools, not another value", () => {
    const configs = registeredConfigs();
    for (const name of ["media_feed_youtube_list", "media_feed_podcast_list"]) {
      expect("outward" in configs.get(name)!).toBe(true);
      expect(configs.get(name)?.outward).toBe("none");
    }
  });
});
