#!/usr/bin/env node
/**
 * Updates VERSION and metadata.version across every skills/<name>/SKILL.md.
 * Usage: node scripts/bump-version.mjs 1.2.0
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const nextVersion = process.argv[2];
if (!nextVersion || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
  console.error("Usage: node scripts/bump-version.mjs <semver>");
  process.exit(1);
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
fs.writeFileSync(path.join(rootDir, "VERSION"), `${nextVersion}\n`, "utf8");

const skillsDir = path.join(rootDir, "skills");
let updated = 0;
for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const skillMd = path.join(skillsDir, entry.name, "SKILL.md");
  if (!fs.existsSync(skillMd)) continue;
  const text = fs.readFileSync(skillMd, "utf8");
  const next = text.replace(/^(\s*version:\s*)"[^"]*"/m, `$1"${nextVersion}"`);
  if (next === text) {
    console.error(`${skillMd}: could not find metadata.version`);
    process.exit(1);
  }
  fs.writeFileSync(skillMd, next, "utf8");
  updated++;
}

console.log(`Bumped VERSION and ${updated} SKILL.md files to ${nextVersion}`);
