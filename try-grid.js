// try-grid.js — LOCAL TEST ONLY: add one record that has a grid, through this connector, as one real
// person, without Claude. It checks AJEN v2.66.1 (the connector's add_records fills a grid) on your
// own machine:   this connector ⇄ your local AJEMS (Django) ⇄ AJEN's permission layer.
//
//   1. In Backend (DEBUG on):   python manage.py ajen_mcp_token <schema> <email>     → prints a token
//   2. Here (the same .env as the running connector, so SESSION_KEY matches):
//        node try-grid.js http://localhost:8080 <org> <token> "<form name>"
//      → lists the fields and grids that person may fill, and writes grid-test.json (one sample record)
//   3. Open grid-test.json, fill what the form needs, then:
//        node try-grid.js http://localhost:8080 <org> <token> "<form name>" grid-test.json
//      → shows AJEMS's preview; the record is added only after you type  yes
//
// Never needed on a server. It adds a real record to the workspace it is pointed at.

import fs from "node:fs";
import readline from "node:readline/promises";
import { config } from "./config.js";
import { seal } from "./seal.js";

const [connector = config.publicUrl, org, ajemsToken, form, file] = process.argv.slice(2);
if (!org || !ajemsToken || !form) {
  console.log('usage: node try-grid.js <connector url> <org> <token> "<form name>" [grid-test.json]');
  console.log("       the token comes from:  python manage.py ajen_mcp_token <schema> <email>");
  process.exit(2);
}
const base = connector.replace(/\/+$/, "");
const access = seal("access", { org, t: ajemsToken, x: Math.floor(Date.now() / 1000) + 7 * 86400, k: "claude" });
let id = 0;
const rpc = async (method, params) => {
  const res = await fetch(`${base}/mcp`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
  if (res.status !== 200) throw new Error(`${method}: HTTP ${res.status} ${await res.text()}`);
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
};
const addRecords = async (args) => {
  const r = await rpc("tools/call", { name: "add_records", arguments: { form, ...args } });
  if (r.isError) throw new Error(`AJEMS refused: ${r.content?.[0]?.text ?? "no reason given"}`);
  return r.structuredContent;
};
const today = new Date().toISOString().slice(0, 10);
const sample = (column, n) => column.kind === "number" ? n : column.kind === "date" ? today
  : column.kind === "time" ? "10:00 AM" : column.kind === "choice" ? (column.choices?.[0] ?? "") : `Test line ${n}`;

try {
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
  const tools = (await rpc("tools/list")).tools.map((t) => t.name);
  if (!tools.includes("add_records")) throw new Error("this person has no add_records tool (no “create” right, or writes are off: AJEN_MCP_WRITES)");

  if (!file) {
    // step 2: what may be filled, and a sample record to edit
    const look = await addRecords({ records: [{}] });
    const fields = look.fields_you_may_fill ?? [];
    const grids = look.grids_you_may_fill;
    console.log(`\n${look.app} › ${look.form}`);
    console.log(`Fields this person may fill: ${fields.join(", ") || "(none)"}`);
    if (!grids) {
      console.log("\nNo grid is listed. Either this form has no grid this person may fill, or the back end is not");
      console.log("on AJEN v2.66.1 yet (copy writes.py and mcp_api.py, restart the back end, try again).");
      process.exit(1);
    }
    const record = Object.fromEntries(fields.map((name) => [name, ""]));
    for (const [grid, columns] of Object.entries(grids)) {
      console.log(`Grid “${grid}”: ${columns.map((c) => `${c.column} (${c.kind}${c.choices ? `: ${c.choices.join(" / ")}` : ""})`).join(", ")}`);
      record[grid] = [1, 2].map((n) => Object.fromEntries(columns.map((c) => [c.column, sample(c, n)])));
    }
    fs.writeFileSync("grid-test.json", JSON.stringify({ records: [record] }, null, 2));
    console.log("\nWrote grid-test.json. Open it, fill the fields this form needs (leave the others empty),");
    console.log(`then run:  node try-grid.js ${base} ${org} <token> "${form}" grid-test.json`);
    process.exit(0);
  }

  // step 3: preview, then add after a typed yes
  const records = JSON.parse(fs.readFileSync(file, "utf8")).records;
  const preview = await addRecords({ records });
  console.log(`\n${preview.app} › ${preview.form}: preview of ${preview.records} record(s)`);
  for (const row of preview.preview) {
    console.log(`\nRecord ${row.row}`);
    for (const [name, value] of Object.entries(row.values ?? {})) {
      if (Array.isArray(value)) { console.log(`  ${name}: ${value.length} line(s)`); value.forEach((line, i) => console.log(`    ${i + 1}. ${JSON.stringify(line)}`)); }
      else console.log(`  ${name}: ${value}`);
    }
    for (const [name, why] of Object.entries(row.problems ?? {})) console.log(`  PROBLEM ${name ? `${name}: ` : ""}${why}`);
    if (row.not_allowed) console.log(`  NOT ALLOWED: ${row.not_allowed.join(", ")}  (a grid here means the back end is not on v2.66.1, or no right to fill it)`);
  }
  if (!preview.can_add) { console.log("\nNothing was added. Fix the problems in the file and run again."); process.exit(1); }
  const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await ask.question(`\nAdd this to ${preview.app} › ${preview.form}? Type yes: `)).trim().toLowerCase();
  ask.close();
  if (answer !== "yes") { console.log("Nothing was added."); process.exit(0); }
  const saved = await addRecords({ records, confirm: true, confirmation_id: preview.confirmation_id });
  console.log(`\nAdded ${saved.added}, failed ${saved.failed}.`);
  for (const r of saved.records ?? []) console.log(`  record ${r.record_id}${r.notes ? `  (${r.notes.join(" ")})` : ""}`);
  for (const e of saved.errors ?? []) console.log(`  row ${e.row} FAILED: ${e.error}`);
  console.log("Open the record in AJEMS: the lines, their numbers, the line formulas and the grid totals should be there.");
  process.exit(saved.failed ? 1 : 0);
} catch (e) {
  console.log(`\nFAIL — ${e.message}`);
  if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(String(e.cause?.code ?? e.message))) console.log("The connector did not answer. Is  node server.js  running at that address?");
  process.exit(1);
}
