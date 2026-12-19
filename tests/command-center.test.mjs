import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  COMMAND_DEFINITIONS,
  COPY,
  normalizeSearchText,
  searchItems
} from "../command-center.js";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const index = read("index.html");
const build = read("scripts/build-web.mjs");
const source = read("command-center.js");

test("command center copy is complete in all ten supported languages", () => {
  const languages = ["en", "es", "fr", "de", "pt", "it", "ja", "ko", "zh", "ar"];
  assert.deepEqual(Object.keys(COPY).sort(), [...languages].sort());
  for (const language of languages) {
    assert.deepEqual(Object.keys(COPY[language]).sort(), Object.keys(COPY.en).sort());
    for (const [key, value] of Object.entries(COPY[language])) {
      assert.equal(typeof value, "string", `${language}.${key}`);
      assert.ok(value.trim(), `${language}.${key} must not be empty`);
    }
  }
});

test("command center indexes only real app controls and has unique ids", () => {
  const ids = COMMAND_DEFINITIONS.map((definition) => definition.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("settings"));
  assert.ok(ids.includes("trade"));
  for (const definition of COMMAND_DEFINITIONS) {
    assert.match(definition.id, /^[a-z0-9-]+$/);
    assert.ok(definition.icon);
    assert.ok(Array.isArray(definition.keywords) && definition.keywords.length);
    if (definition.target.startsWith("#")) {
      assert.match(index, new RegExp(`id="${definition.target.slice(1)}"`), definition.id);
    } else {
      const href = /href="([^"]+)"/.exec(definition.target)?.[1];
      assert.ok(href, definition.id);
      assert.match(index, new RegExp(`href="${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), definition.id);
    }
  }
});

test("command center search is accent-insensitive and ranks exact labels first", () => {
  assert.equal(normalizeSearchText("  Configuración RÁPIDA!  "), "configuracion rapida");
  const items = [
    {id: "pro", label: "Pro Signals", keywords: ["trade", "señales"]},
    {id: "trade", label: "Trade", keywords: ["trading", "operar"]},
    {id: "settings", label: "Settings", keywords: ["ajustes", "configuración"]},
    {id: "backup", label: "Data and backup", keywords: ["datos", "respaldo"]}
  ];
  assert.deepEqual(searchItems(items, "trade").map((item) => item.id), ["trade", "pro"]);
  assert.deepEqual(searchItems(items, "configuracion").map((item) => item.id), ["settings"]);
  assert.deepEqual(searchItems(items, "respaldo datos").map((item) => item.id), ["backup"]);
  assert.deepEqual(searchItems(items, "zzzz"), []);
  assert.deepEqual(searchItems(items, "").map((item) => item.id), items.map((item) => item.id));
});

test("command center is wired into the topbar, build and mobile allowlist", () => {
  assert.match(index, /id="commandCenterBtn"/);
  assert.match(index, /aria-haspopup="dialog"/);
  assert.match(index, /aria-keyshortcuts="Control\+K Meta\+K"/);
  assert.match(index, /<script type="module" src="command-center\.js"><\/script>/);
  assert.match(index, /\.top-actions \.pill-btn#commandCenterBtn\s*\{[^}]*display:\s*inline-flex !important;[^}]*order:\s*-2;/s);
  assert.match(build, /"command-center\.js"/);
});

test("command center has accessible dialog controls and keyboard navigation", () => {
  assert.match(source, /role="combobox"/);
  assert.match(source, /role="listbox"/);
  assert.match(source, /aria-activedescendant/);
  assert.match(source, /aria-labelledby="commandCenterTitle"/);
  assert.match(source, /event\.ctrlKey \|\| event\.metaKey/);
  assert.match(source, /event\.key === "ArrowDown"/);
  assert.match(source, /event\.key === "ArrowUp"/);
  assert.match(source, /event\.key === "Enter"/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /aria-selected/);
  assert.match(source, /Ask JamdDmaj AI/);
  assert.match(source, /id: "ask-ai"/);
  assert.match(source, /dispatchEvent\(new Event\("input"/);
});

test("Discover describes the command center and uses the release cache key", () => {
  const discover = read("discover.js");
  const discoverHtml = read("discover.html");
  const packageVersion = JSON.parse(read("package.json")).version;
  assert.ok((discover.match(/Ctrl\/Cmd\+K/g) || []).length >= 10);
  assert.match(discoverHtml, new RegExp(`discover\\.js\\?v=${packageVersion.replaceAll(".", "\\.")}`));
});
