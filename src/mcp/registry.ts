import "server-only";

import { z } from "zod";
import type { ExtensionMcpToolServer, ExtensionMcpToolResult } from "@cinatra-ai/sdk-extensions";
import { createMediaFeedsPrimitiveHandlers } from "./handlers";
import { youtubeListSchema, podcastListSchema } from "./schemas";

// The two `media_feed_*` handlers read only `request.input` (they fetch public
// YouTube/podcast data via the input URL + the ambient connector token); they do
// NOT consume `request.actor`. Authorization is enforced upstream at the MCP
// boundary (kernel; inventory-augment marks both primitives `status:"enforced"`),
// so a static model actor is passed and the host `mcpRequestContextStorage` read
// is dropped — keeping the connector off `@cinatra-ai/mcp-server`.
const STATIC_AGENT_ACTOR = { actorType: "model", source: "agent" } as const;

const TOOL_META: Record<string, { description: string; inputSchema: z.ZodTypeAny }> = {
  "media_feed_youtube_list": {
    description:
      "List uploads from a YouTube channel via YouTube Data API v3. Accepts youtube.com/@handle, /channel/UC..., /user/<name>, or /c/<slug> URLs. Rejects /watch, /shorts, /playlist, and youtu.be (video URLs, not channel listings). Requires the YouTube connector to be connected via Nango at /configuration/llm. Returns { channelTitle, channelUrl, episodes: [{ id, title, link, mediaUrl, description?, publishedAt? }] }.",
    inputSchema: youtubeListSchema,
  },
  "media_feed_podcast_list": {
    description:
      "List episodes from a podcast website by discovering its RSS/Atom feed. Probes <link rel='alternate'> + 14 well-known feed paths. Supports filterMode='latest' (top N by publishedAt DESC) or filterMode='date_range' (bracket by dateFrom/dateTo). Returns { podcastTitle, websiteUrl, feedUrl, episodes: [{ id, title, link?, mediaUrl, description?, publishedAt?, duration? }] }.",
    inputSchema: podcastListSchema,
  },
};

// cinatra#4515: a registration states whether its tool acts outward on a
// person's behalf. Both tools of this connector state `outward: "none"`: they
// only read, a YouTube channel's uploads through the YouTube Data API and a
// podcast's episodes from its public feed, and they write nothing, there or
// here. The statement lets the host tell "does not act outward" from "nothing
// stated". It is a statement, not a permission: the host still decides the
// tool by its own rules. A host older than SDK ABI 2.9.0 cannot read the value
// and holds the tool during an agent run. Spread from a constant so an SDK
// config type without the field still accepts it.
const NO_OUTWARD_TOOL_NAMES = new Set(["media_feed_youtube_list", "media_feed_podcast_list"]);
const NO_OUTWARD = { outward: "none" as const };

export function registerMediaFeedsPrimitives(server: ExtensionMcpToolServer) {
  const handlers = createMediaFeedsPrimitiveHandlers();
  for (const [name, handler] of Object.entries(handlers)) {
    const meta = TOOL_META[name] ?? { description: name, inputSchema: z.object({}).passthrough() };
    server.registerTool(
      name,
      {
        title: name,
        description: meta.description,
        inputSchema: meta.inputSchema,
        ...(NO_OUTWARD_TOOL_NAMES.has(name) ? NO_OUTWARD : {}),
      },
      async (input: unknown): Promise<ExtensionMcpToolResult> => {
        const result = await handler({
          primitiveName: name,
          input,
          actor: STATIC_AGENT_ACTOR,
          mode: "agentic",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent:
            Array.isArray(result)
              ? { items: result }
              : typeof result === "object" && result !== null
                ? (result as Record<string, unknown>)
                : { result },
        };
      },
    );
  }
}
