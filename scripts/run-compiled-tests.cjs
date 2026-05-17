const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");

const root = path.join(process.cwd(), ".test-dist");
process.env.NODE_ENV ??= "test";
process.env.SHIPGUARD_QUEUE_DRIVER ??= "memory";
process.env.NODE_PATH = [
  path.join(process.cwd(), "node_modules"),
  path.join(process.cwd(), "apps", "api", "node_modules"),
  path.join(process.cwd(), "packages", "shared", "node_modules")
].join(path.delimiter);
Module._initPaths();

function collectSpecFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }

  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return collectSpecFiles(fullPath);
      }
      return entry.isFile() && entry.name.endsWith(".spec.js") ? [fullPath] : [];
    })
    .sort();
}

const specs = collectSpecFiles(root);
if (specs.length === 0) {
  throw new Error(`No compiled test files found under ${root}`);
}

for (const spec of specs) {
  require(spec);
}
