#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "../src/cli.mjs";

function resolveRealOrAbsPath(targetPath) {
  try {
    return fs.realpathSync(targetPath);
  } catch (err) {
    return err ? path.resolve(targetPath) : path.resolve(targetPath);
  }
}

export function isDirectExecution(importMetaUrl) {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  return resolveRealOrAbsPath(fileURLToPath(importMetaUrl)) === resolveRealOrAbsPath(argv1);
}

if (isDirectExecution(import.meta.url)) {
  await runCli(process.argv.slice(2));
}
