import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { validateRepo } from "../scripts/validate.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("validateRepo succeeds on the actual yovo-skills repo", () => {
  const res = validateRepo(repoRoot);
  assert.deepEqual(res.errors, []);
  assert.ok(res.skillCount >= 6);
});

test("validateRepo catches missing NOT for, unlinked references, ../ paths, and version drift", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "yovo-skills-test-"));
  try {
    fs.writeFileSync(path.join(tmp, "VERSION"), "1.0.0\n");
    fs.writeFileSync(path.join(tmp, "README.md"), "# Test\n");
    const skillDir = path.join(tmp, "skills", "yovo-demo");
    fs.mkdirSync(path.join(skillDir, "references"), { recursive: true });
    fs.writeFileSync(
      path.join(skillDir, "SKILL.md"),
      `---
name: yovo-demo
description: >-
  Demo skill. Use when: testing.
license: MIT
metadata:
  author: yovo
  version: "0.9.0"
---

# Demo
See ../other/SKILL.md
`,
    );
    fs.writeFileSync(path.join(skillDir, "references", "orphan.md"), "# Orphan\n");

    const res = validateRepo(tmp);
    assert.ok(res.errors.some((e) => e.includes('NOT for')));
    assert.ok(res.errors.some((e) => e.includes("metadata.version")));
    assert.ok(res.errors.some((e) => e.includes("not linked")));
    assert.ok(res.errors.some((e) => e.includes("../")));
    assert.ok(res.errors.some((e) => e.includes("README.md")));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
