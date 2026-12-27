// Telefon uygulaması internetsizken de açılsın: servis çalışanının listesi arayüzün gerçekten kullandığı dosyalarla aynı olmalı.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../jarvis/ui/static/", import.meta.url)), sw = fs.readFileSync(ROOT + "sw.js", "utf8");
const SHELL = new Function(sw.slice(sw.indexOf("const SHELL"), sw.indexOf("self.addEventListener")) + "; return SHELL;")();

test("önbellek listesindeki her dosya var, iki kez yazılan yok", () => {
  for (const f of SHELL) if (f !== "./") assert.ok(fs.existsSync(ROOT + f), f);
  assert.equal(new Set(SHELL).size, SHELL.length);
});

test("arayüzün içe aktardığı her dosya ve hazır projeler önbellekte", () => {
  const seen = new Set(), miss = new Set(), todo = ["js/main.js", "js/os-screen2.js", "js/sim/worker.js"];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f); if (!SHELL.includes(f)) miss.add(f); if (!f.endsWith(".js") || /vendor/.test(f)) continue;
    const src = fs.readFileSync(ROOT + f, "utf8"), add = (m) => { const p = path.posix.join(path.posix.dirname(f), m); if (!p.endsWith("/") && fs.existsSync(ROOT + p)) todo.push(p); };
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) add(m[1]); for (const m of src.matchAll(/new URL\(\s*["'](\.{1,2}\/[^"']+)["']/g)) add(m[1]);
  }
  const lib = JSON.parse(fs.readFileSync(ROOT + "js/maker/projects/index.json", "utf8")).projects; for (const p of lib) for (const e of ["json", "ino"]) if (!SHELL.includes(`js/maker/projects/${p.id}.${e}`)) miss.add(p.id + "." + e);
  assert.deepEqual([...miss], [], "sw.js SHELL listesine eklenmeli");
});
