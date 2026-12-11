// content.js — what one tool answer looks like to the AI client (Claude, ChatGPT).
//
// Almost every answer from AJEMS is a small object: it goes on as text (JSON) and as structuredContent.
// read_file is the exception (AJEMS v2.72.0): a file's text can be long and a scanned page is a picture, so AJEMS
// answers {"_content": [{type: "text", text}, {type: "image", data, mimeType}, …]} and those blocks go on as they
// are — the text once, not wrapped in JSON, and each picture as a picture. AJEMS sends blocks only to a connector
// that asks for them (ajems.js sends "X-Ajen-Mcp-Content: blocks"), so an older connector never gets them.

const PICTURES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_PICTURE_CHARS = 4_000_000;      // one picture, as base64 (about 3 MB)
const MAX_BLOCKS = 12;

/** The blocks of an answer that has them (only text and pictures, checked one by one), else null. */
export function blocksOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) || !Array.isArray(value._content)) return null;
  const out = [];
  for (const block of value._content.slice(0, MAX_BLOCKS)) {
    if (!block || typeof block !== "object") continue;
    if (block.type === "text" && typeof block.text === "string" && block.text) {
      out.push({ type: "text", text: block.text });
    } else if (block.type === "image" && typeof block.data === "string" && block.data &&
               block.data.length <= MAX_PICTURE_CHARS && PICTURES.has(block.mimeType) &&
               /^[A-Za-z0-9+/]+={0,2}$/.test(block.data)) {
      out.push({ type: "image", data: block.data, mimeType: block.mimeType });
    }
  }
  return out.length ? out : null;
}

/** A tool's answer as an MCP result. */
export function toolResult(value, isError = false) {
  const blocks = isError ? null : blocksOf(value);
  if (blocks) return { content: blocks };
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}),
           ...(!isError && value && typeof value === "object" && !Array.isArray(value) ? { structuredContent: value } : {}) };
}
