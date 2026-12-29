#!/usr/bin/env node
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

function normalizeLicenseField(raw) {
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim();
  }
  if (raw && typeof raw === "object" && typeof raw.type === "string" && raw.type.trim()) {
    return raw.type.trim();
  }
  return "UNKNOWN";
}

function findPackageJson(depName, fromDir) {
  const req = createRequire(path.join(fromDir, "__resolver__.js"));
  try {
    return req.resolve(`${depName}/package.json`);
  } catch {
    let cur = fromDir;
    while (true) {
      const candidate = path.join(cur, "node_modules", depName, "package.json");
      if (fs.existsSync(candidate)) {
        return candidate;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }
  return null;
}

export function collectProductionLicenses(rootDir = process.cwd()) {
  const rootPkgPath = path.join(rootDir, "package.json");
  if (!fs.existsSync(rootPkgPath)) {
    throw new Error(`package.json not found in ${rootDir}`);
  }

  const visited = new Set();
  const grouped = {};

  function addEntry(pkgName, pkgVersion, rawLicense) {
    const license = normalizeLicenseField(rawLicense);
    if (!grouped[license]) {
      grouped[license] = [];
    }
    grouped[license].push({
      name: `${pkgName}@${pkgVersion || "0.0.0"}`,
      license
    });
  }

  function walkPackage(pkgJsonPath) {
    const realPkgPath = resolveRealOrAbsPath(pkgJsonPath);
    if (visited.has(realPkgPath)) return;
    visited.add(realPkgPath);

    const pkg = JSON.parse(fs.readFileSync(realPkgPath, "utf8"));
    const pkgDir = path.dirname(realPkgPath);
    addEntry(pkg.name || path.basename(pkgDir), pkg.version || "0.0.0", pkg.license ?? pkg.licenses);

    const deps = pkg.dependencies && typeof pkg.dependencies === "object" ? Object.keys(pkg.dependencies) : [];
    for (const depName of deps) {
      const depPkgPath = findPackageJson(depName, pkgDir);
      if (!depPkgPath) {
        throw new Error(`Installed production dependency not found: ${depName} (required by ${pkg.name})`);
      }
      walkPackage(depPkgPath);
    }
  }

  walkPackage(rootPkgPath);

  for (const list of Object.values(grouped)) {
    list.sort((a, b) => a.name.localeCompare(b.name));
  }
  return grouped;
}

function parseArgs(argv) {
  let rootDir = process.cwd();
  let outPath = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--root") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--root requires a directory path");
      }
      rootDir = path.resolve(next);
      i += 1;
    } else if (arg === "--out") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--out requires a file path");
      }
      outPath = path.resolve(next);
      i += 1;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return { rootDir, outPath };
}

function main() {
  try {
    const { rootDir, outPath } = parseArgs(process.argv.slice(2));
    const map = collectProductionLicenses(rootDir);
    const json = JSON.stringify(map, null, 2) + "\n";
    if (outPath) {
      fs.writeFileSync(outPath, json, "utf8");
    } else {
      process.stdout.write(json);
    }
  } catch (err) {
    console.error(`[collect-licenses] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

if (isDirectExecution(import.meta.url)) {
  main();
}
