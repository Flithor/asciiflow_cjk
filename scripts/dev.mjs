// Local development server that does not require Bazel.
//
//   node scripts/dev.mjs           build, watch, and serve on http://localhost:8080
//   node scripts/dev.mjs --build   build once into dist/ and exit
//   PORT=9000 node scripts/dev.mjs serve on a different port
//
// The production build is still `bazel build client:bundle`. This script only
// reproduces the same esbuild step (entry client/app.tsx, CSS modules, path
// alias) so the app can be exercised locally with just Node and pnpm.

import { createHash } from "node:crypto";
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const args = new Set(process.argv.slice(2));
const buildOnly = args.has("--build");
const port = Number(process.env.PORT || 8080);

// Fonts are normally fetched by Bazel (see MODULE.bazel http_file rules); the
// dev server downloads the same files into dist/public/fonts so @font-face in
// client/index.html resolves without Bazel.
const FONTS = [
  {
    file: "SourceCodePro-Regular.woff2",
    url: "https://raw.githubusercontent.com/adobe-fonts/source-code-pro/release/WOFF2/TTF/SourceCodePro-Regular.ttf.woff2",
    sha256: "714eee29b70d191f5bf4b3a06b68f2c50522b1303d31c7d44dcefdcc5f9defd0",
  },
  {
    file: "SourceCodePro-Medium.woff2",
    url: "https://raw.githubusercontent.com/adobe-fonts/source-code-pro/release/WOFF2/TTF/SourceCodePro-Medium.ttf.woff2",
    sha256: "924641f3612b80982d2d32350d4bed27fad682d7220b3dcf2f3370c94b949c34",
  },
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function log(message) {
  process.stdout.write(`[dev] ${message}\n`);
}

function copyStatic() {
  copyFileSync(join(root, "client", "index.html"), join(dist, "index.html"));
  const publicDir = join(root, "client", "public");
  if (existsSync(publicDir)) {
    mkdirSync(join(dist, "public"), { recursive: true });
    for (const entry of readdirRecursive(publicDir)) {
      const target = join(dist, "public", entry.relative);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(entry.absolute, target);
    }
  }
}

function readdirRecursive(dir) {
  const results = [];
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const absolute = join(dir, name.name);
    if (name.isDirectory()) {
      for (const child of readdirRecursive(absolute)) {
        results.push({
          absolute: child.absolute,
          relative: join(name.name, child.relative),
        });
      }
    } else {
      results.push({ absolute, relative: name.name });
    }
  }
  return results;
}

async function ensureFonts() {
  const fontsDir = join(dist, "public", "fonts");
  mkdirSync(fontsDir, { recursive: true });
  for (const font of FONTS) {
    const target = join(fontsDir, font.file);
    if (existsSync(target) && sha256(readFileSync(target)) === font.sha256) {
      continue;
    }
    log(`downloading ${font.file}`);
    try {
      const response = await fetch(font.url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const digest = sha256(buffer);
      if (digest !== font.sha256) {
        throw new Error(`sha256 mismatch (${digest})`);
      }
      writeFileSync(target, buffer);
    } catch (error) {
      log(
        `could not download ${font.file}: ${error.message}. ` +
          `The app still runs using the fallback monospace stack.`
      );
    }
  }
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function buildOptions() {
  return {
    absWorkingDir: root,
    entryPoints: ["client/app.tsx"],
    bundle: true,
    outfile: "dist/bundle.js",
    platform: "browser",
    target: ["es2020"],
    // client/index.html loads bundle.js as a classic script (not type="module").
    format: "iife",
    loader: { ".module.css": "local-css" },
    define: { "process.env.NODE_ENV": '"development"' },
    sourcemap: true,
    logLevel: "info",
  };
}

function serve() {
  const server = createServer((request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    } catch {
      response.writeHead(400).end("bad request");
      return;
    }
    if (pathname.endsWith("/")) pathname += "index.html";
    const filePath = normalize(join(dist, pathname));
    if (
      filePath !== dist &&
      !filePath.startsWith(dist + sep)
    ) {
      response.writeHead(403).end("forbidden");
      return;
    }
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      // Unknown path: fall back to the single page app shell.
      const shell = join(dist, "index.html");
      if (!existsSync(shell)) {
        response.writeHead(404).end("dist/index.html missing — run a build first");
        return;
      }
      response.writeHead(200, {
        "content-type": MIME[".html"],
        "cache-control": "no-store",
      });
      createReadStream(shell).pipe(response);
      return;
    }
    response.writeHead(200, {
      "content-type": MIME[extname(filePath).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
    });
    createReadStream(filePath).pipe(response);
  });
  server.listen(port, "127.0.0.1", () => {
    log(`serving ${dist} at http://localhost:${port}/`);
  });
  return server;
}

async function main() {
  mkdirSync(dist, { recursive: true });

  if (buildOnly) {
    await esbuild.build(buildOptions());
    copyStatic();
    await ensureFonts();
    log("build complete");
    return;
  }

  const context = await esbuild.context(buildOptions());
  await context.rebuild();
  copyStatic();
  await ensureFonts();
  await context.watch();
  log("watching client/ for changes (refresh the browser after a rebuild)");
  serve();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
