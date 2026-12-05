#!/usr/bin/env node
/**
 * Structural and content validation for yovo-skills.
 * Node 18+, zero dependencies. Exits non-zero on any error.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_FRONTMATTER_KEYS = new Set([
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
]);
const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SOFT_LINE_LIMIT = 220;
const HARD_LINE_LIMIT = 350;

const BANNED_PATTERNS = [
  { literal: 'import yovo from "@yovopayments/node"', reason: 'use `import Yovo from "@yovopayments/node"` (PascalCase class)' },
  { literal: "new yovo(", reason: "use `new Yovo(...)` (PascalCase class)" },
  { literal: "from yovo import yovo", reason: "use `from yovo import Yovo` (PascalCase class)" },
  { literal: "/.well-known/skills/", reason: "skills moved to yovopayments/yovo-skills; remove old docs.yovo.de/.well-known/skills/ URL" },
];

export function parseFrontmatter(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source);
  if (!match) return null;
  const rawYaml = match[1];
  const body = match[2];
  const lines = rawYaml.split(/\r?\n/);

  const data = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i++;
      continue;
    }
    const keyMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!keyMatch) {
      return { error: `cannot parse frontmatter line: ${line}` };
    }
    const [, key, rest] = keyMatch;
    if (rest === "" && i + 1 < lines.length && /^\s+[A-Za-z0-9_-]+:/.test(lines[i + 1])) {
      const nested = {};
      i++;
      while (i < lines.length && /^\s+/.test(lines[i])) {
        const sub = /^\s+([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
        if (!sub) return { error: `cannot parse metadata line: ${lines[i]}` };
        const rawVal = sub[2].trim();
        const isQuoted = (rawVal.startsWith('"') && rawVal.endsWith('"')) || (rawVal.startsWith("'") && rawVal.endsWith("'"));
        nested[sub[1]] = isQuoted ? rawVal.slice(1, -1) : rawVal;
        i++;
      }
      data[key] = nested;
      continue;
    }
    if (/^[>|]-?$/.test(rest)) {
      const block = [];
      i++;
      while (i < lines.length && (/^\s+\S/.test(lines[i]) || lines[i].trim() === "")) {
        if (lines[i].trim() !== "") block.push(lines[i].trim());
        i++;
      }
      data[key] = block.join(" ");
      continue;
    }
    data[key] = rest.replace(/^["']|["']$/g, "");
    i++;
  }

  return { frontmatter: data, body };
}

function listFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else {
      results.push(full);
    }
  }
  return results.sort();
}

export function validateRepo(rootDir) {
  const errors = [];
  const warnings = [];
  const rel = (p) => path.relative(rootDir, p).split(path.sep).join("/");
  const addError = (p, msg) => errors.push(`${typeof p === "string" ? p : rel(p)}: ${msg}`);
  const addWarn = (p, msg) => warnings.push(`${typeof p === "string" ? p : rel(p)}: ${msg}`);

  const versionFile = path.join(rootDir, "VERSION");
  if (!fs.existsSync(versionFile)) {
    addError("VERSION", "missing root VERSION file");
    return { errors, warnings, skillCount: 0, version: null };
  }
  const version = fs.readFileSync(versionFile, "utf8").trim();
  if (!SEMVER_PATTERN.test(version)) {
    addError("VERSION", `invalid semver "${version}"`);
  }

  const skillsDir = path.join(rootDir, "skills");
  if (!fs.existsSync(skillsDir)) {
    addError("skills", "missing skills/ directory");
    return { errors, warnings, skillCount: 0, version };
  }

  const skillDirs = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => path.join(skillsDir, d.name))
    .sort();

  if (skillDirs.length === 0) {
    addError("skills", "no skill directories found");
  }

  for (const skillDir of skillDirs) {
    const folderName = path.basename(skillDir);
    const skillMd = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(skillMd)) {
      addError(skillDir, "missing SKILL.md");
      continue;
    }

    const source = fs.readFileSync(skillMd, "utf8");
    const parsed = parseFrontmatter(source);
    if (!parsed || parsed.error) {
      addError(skillMd, parsed?.error ?? "missing YAML frontmatter");
      continue;
    }

    const { frontmatter, body } = parsed;

    for (const key of Object.keys(frontmatter)) {
      if (!ALLOWED_FRONTMATTER_KEYS.has(key)) {
        addError(skillMd, `frontmatter key "${key}" is outside the Agent Skills spec`);
      }
    }

    const name = frontmatter.name;
    if (name !== folderName) {
      addError(skillMd, `name "${name}" must match folder "${folderName}"`);
    }
    if (typeof name !== "string" || !NAME_PATTERN.test(name) || name.length > 64) {
      addError(skillMd, `invalid skill name "${name}"`);
    }

    const desc = frontmatter.description;
    if (typeof desc !== "string" || !desc.trim()) {
      addError(skillMd, "description is missing");
    } else {
      if (desc.length > 1024) {
        addError(skillMd, `description is ${desc.length} chars (max 1024)`);
      }
      if (!desc.includes("Use when")) {
        addError(skillMd, `description must include a "Use when" clause`);
      }
      if (!desc.includes("NOT for")) {
        addError(skillMd, `description must include a "NOT for" clause`);
      }
    }

    const metadata = frontmatter.metadata;
    if (!metadata || typeof metadata !== "object") {
      addError(skillMd, "metadata block is missing");
    } else if (metadata.version !== version) {
      addError(skillMd, `metadata.version "${metadata.version}" != VERSION "${version}"`);
    }

    const lineCount = source.split(/\r?\n/).length;
    if (lineCount > HARD_LINE_LIMIT) {
      addError(skillMd, `${lineCount} lines exceeds hard limit (${HARD_LINE_LIMIT})`);
    } else if (lineCount > SOFT_LINE_LIMIT) {
      addWarn(skillMd, `${lineCount} lines exceeds soft target (${SOFT_LINE_LIMIT})`);
    }

    // Validate references/
    const refsDir = path.join(skillDir, "references");
    const linkedRefs = new Set();
    for (const m of body.matchAll(/references\/([A-Za-z0-9_.\-/]+\.md)/g)) {
      // Ignore cross-skill references on lines like `` `yovo-billing` → `references/a.md`, `references/b.md` ``
      const lineStart = body.lastIndexOf("\n", m.index) + 1;
      const lineBefore = body.slice(lineStart, m.index);
      const crossSkill = /`(yovo-[a-z-]+)`\s*(?:→|->)/.exec(lineBefore);
      if (crossSkill && crossSkill[1] !== folderName) continue;
      linkedRefs.add(m[1]);
    }
    for (const ref of linkedRefs) {
      if (!fs.existsSync(path.join(refsDir, ref))) {
        addError(skillMd, `references "references/${ref}", which does not exist`);
      }
    }
    for (const refFile of listFilesRecursive(refsDir).filter((f) => f.endsWith(".md"))) {
      const relRef = path.relative(refsDir, refFile).split(path.sep).join("/");
      if (!linkedRefs.has(relRef) && !body.includes(`references/${relRef}`)) {
        addError(refFile, `not linked from ${rel(skillMd)}`);
      }
    }

    // Validate scripts/
    const scriptsDir = path.join(skillDir, "scripts");
    for (const scriptFile of listFilesRecursive(scriptsDir)) {
      const relScript = path.relative(skillDir, scriptFile).split(path.sep).join("/");
      if (!body.includes(relScript)) {
        addError(scriptFile, `not mentioned in ${rel(skillMd)}`);
      }
    }

    // Check markdown files for ../ paths and banned patterns
    const mdFiles = [skillMd, ...listFilesRecursive(refsDir).filter((f) => f.endsWith(".md"))];
    for (const mdFile of mdFiles) {
      const text = fs.readFileSync(mdFile, "utf8");
      const lines = text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/(^|[^./])\.\.\//.test(line)) {
          addError(`${rel(mdFile)}:${idx + 1}`, "contains a ../ path; skills must be self-contained");
        }
        for (const banned of BANNED_PATTERNS) {
          if (line.includes(banned.literal)) {
            addError(`${rel(mdFile)}:${idx + 1}`, `banned pattern "${banned.literal}": ${banned.reason}`);
          }
        }
      });
    }
  }

  // README must link every skill
  const readmePath = path.join(rootDir, "README.md");
  if (fs.existsSync(readmePath)) {
    const readme = fs.readFileSync(readmePath, "utf8");
    for (const skillDir of skillDirs) {
      const name = path.basename(skillDir);
      if (!readme.includes(`(skills/${name})`)) {
        addError("README.md", `skills table does not link (skills/${name})`);
      }
    }
  }

  return { errors, warnings, skillCount: skillDirs.length, version };
}

function main() {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { errors, warnings, skillCount, version } = validateRepo(rootDir);
  for (const w of warnings) console.warn(`warning  ${w}`);
  for (const e of errors) console.error(`error    ${e}`);
  if (errors.length > 0) {
    console.error(`\n${errors.length} error(s), ${warnings.length} warning(s)`);
    process.exit(1);
  }
  console.log(`OK: ${skillCount} skills validated (version ${version}, ${warnings.length} warning(s))`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
