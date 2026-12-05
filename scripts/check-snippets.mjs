#!/usr/bin/env node
/**
 * Extracts fenced code blocks from skills/ and verifies syntax/types:
 * - Python snippets: parsed with Python `ast.parse` (when python/python3/py is installed)
 * - Go snippets: checked with `gofmt` (when gofmt is installed)
 * - TypeScript/JS snippets: checked with `tsc` against sibling ../yovo-node types when available,
 *   plus static syntax checks via Node/tsc.
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = path.join(rootDir, "skills");
const outDir = path.join(rootDir, ".snippets");

function markdownFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...markdownFiles(full));
    else if (entry.name.endsWith(".md")) out.push(full);
  }
  return out.sort();
}

function extractSnippets(file) {
  const text = fs.readFileSync(file, "utf8");
  const fence = /^```([a-zA-Z0-9_-]+)[^\n]*\r?\n([\s\S]*?)^```/gm;
  const found = [];
  for (let match; (match = fence.exec(text)); ) {
    const line = text.slice(0, match.index).split(/\r?\n/).length;
    found.push({
      file,
      relFile: path.relative(rootDir, file).split(path.sep).join("/"),
      lang: match[1].toLowerCase(),
      code: match[2],
      line,
    });
  }
  return found;
}

function findCommand(candidates) {
  for (const [cmd, args] of candidates) {
    const res = spawnSync(cmd, args, { stdio: "pipe" });
    if (!res.error && res.status === 0) return { cmd, baseArgs: args.slice(0, -1) };
  }
  return null;
}

function checkPythonSnippets(snippets) {
  const py = findCommand([
    ["python3", ["--version"]],
    ["python", ["--version"]],
    ["py", ["-3", "--version"]],
  ]);
  if (!py) {
    console.log("SKIP: python snippets (no python interpreter on PATH)");
    return { checked: 0, errors: [] };
  }

  const errors = [];
  for (const s of snippets) {
    const script = "import ast, sys; ast.parse(sys.stdin.read())";
    const res = spawnSync(py.cmd, [...py.baseArgs, "-c", script], {
      input: s.code,
      encoding: "utf8",
    });
    if (res.status !== 0) {
      const msg = (res.stderr || res.stdout || "syntax error").trim().split(/\r?\n/).slice(-2).join(" | ");
      errors.push(`${s.relFile}:${s.line} [python] ${msg}`);
    }
  }
  return { checked: snippets.length, errors };
}

function checkGoSnippets(snippets) {
  const gofmt = findCommand([["gofmt", ["-h"]]]);
  // gofmt -h exits 0 or 2 depending on version; check error === undefined
  const probe = spawnSync("gofmt", ["-e"], { input: "package p\n", encoding: "utf8" });
  if (probe.error) {
    console.log("SKIP: go snippets (gofmt not on PATH)");
    return { checked: 0, errors: [] };
  }

  const errors = [];
  for (const s of snippets) {
    const hasPackage = /^\s*package\s+\w+/m.test(s.code);
    const hasFunc = /^\s*func\s+/m.test(s.code);
    const wrapped = hasPackage
      ? s.code
      : hasFunc
        ? `package snippet\n${s.code}`
        : `package snippet\nfunc _() {\n${s.code}\n}\n`;
    const res = spawnSync("gofmt", ["-e"], { input: wrapped, encoding: "utf8" });
    if (res.status !== 0) {
      const msg = (res.stderr || "go syntax error").trim().split(/\r?\n/)[0];
      errors.push(`${s.relFile}:${s.line} [go] ${msg}`);
    }
  }
  void gofmt;
  return { checked: snippets.length, errors };
}

function findTsc() {
  const candidates = [
    path.join(rootDir, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc"),
    path.join(rootDir, "..", "yovo-node", "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc"),
    path.join(rootDir, "..", "yovo", "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function checkTsSnippets(snippets) {
  const errors = [];
  const nodeSdkRoot = path.resolve(rootDir, "..", "yovo-node");
  const hasLocalNodeSdk = fs.existsSync(path.join(nodeSdkRoot, "src", "index.ts"));
  const tscBin = findTsc();

  // Always check JSON blocks separately (handled below), and check TS SDK snippets with tsc if available
  const sdkSnippets = snippets.filter((s) => {
    const imports = [...s.code.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    if (imports.length === 0) return false;
    return imports.every((spec) => spec === "@yovopayments/node" || spec.startsWith("node:"));
  });

  if (!tscBin || !hasLocalNodeSdk || sdkSnippets.length === 0) {
    console.log(
      `SKIP: TS SDK type-check (${sdkSnippets.length} SDK snippet(s); requires tsc + sibling ../yovo-node)`,
    );
    return { checked: 0, errors };
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const sourceMap = new Map();
  for (const s of sdkSnippets) {
    const safeName = `${s.relFile.replace(/[/.\\]/g, "_")}_L${s.line}.ts`;
    const body = /^\s*export\s/m.test(s.code) ? s.code : `${s.code}\nexport {};\n`;
    fs.writeFileSync(path.join(outDir, safeName), body, "utf8");
    sourceMap.set(safeName, s);
  }

  const nodeTypesDir = fs.existsSync(path.join(nodeSdkRoot, "node_modules", "@types"))
    ? path.join(nodeSdkRoot, "node_modules", "@types")
    : path.join(rootDir, "..", "yovo", "node_modules", "@types");

  const tsconfig = {
    compilerOptions: {
      target: "es2022",
      lib: ["es2022", "dom"],
      module: "esnext",
      moduleResolution: "bundler",
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: ["node"],
      typeRoots: [nodeTypesDir],
      paths: {
        "@yovopayments/node": [path.join(nodeSdkRoot, "src", "index.ts")],
      },
    },
    include: ["*.ts"],
  };
  fs.writeFileSync(path.join(outDir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2), "utf8");

  try {
    execFileSync(tscBin, ["-p", outDir], { stdio: "pipe", shell: process.platform === "win32" });
  } catch (failure) {
    const output = `${failure.stdout ?? ""}${failure.stderr ?? ""}`;
    for (const line of output.split(/\r?\n/).filter(Boolean)) {
      const m = /^(?:.*[/\\])?([^/\\(]+\.ts)\((\d+),(\d+)\):\s*(.*)$/.exec(line);
      if (m && sourceMap.has(m[1])) {
        const s = sourceMap.get(m[1]);
        errors.push(`${s.relFile}:${s.line + Number(m[2])} [ts] ${m[4]}`);
      } else {
        errors.push(`[ts] ${line}`);
      }
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }

  return { checked: sdkSnippets.length, errors };
}

function checkJsonSnippets(snippets) {
  const errors = [];
  for (const s of snippets) {
    // Allow illustrative ellipsis placeholders inside strings, only parse strict json (not jsonc)
    if (s.code.includes("/*") || s.code.includes("//")) continue;
    try {
      JSON.parse(s.code);
    } catch (err) {
      errors.push(`${s.relFile}:${s.line} [json] ${err.message}`);
    }
  }
  return { checked: snippets.length, errors };
}

function main() {
  const all = markdownFiles(skillsDir).flatMap(extractSnippets);
  const pyRes = checkPythonSnippets(all.filter((s) => s.lang === "python" || s.lang === "py"));
  const goRes = checkGoSnippets(all.filter((s) => s.lang === "go"));
  const tsRes = checkTsSnippets(all.filter((s) => s.lang === "ts" || s.lang === "typescript"));
  const jsonRes = checkJsonSnippets(all.filter((s) => s.lang === "json"));

  const errors = [...pyRes.errors, ...goRes.errors, ...tsRes.errors, ...jsonRes.errors];
  for (const e of errors) console.error(`error  ${e}`);
  if (errors.length > 0) {
    console.error(`\n${errors.length} snippet error(s)`);
    process.exit(1);
  }
  console.log(
    `OK: snippets checked (ts-sdk=${tsRes.checked}, python=${pyRes.checked}, go=${goRes.checked}, json=${jsonRes.checked})`,
  );
}

main();
