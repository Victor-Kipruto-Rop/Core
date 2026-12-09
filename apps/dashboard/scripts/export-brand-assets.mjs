import { chromium } from "@playwright/test";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "../../..");
const brandingDirectory = path.join(
  repositoryRoot,
  "apps/dashboard/public/branding",
);
const keycloakLoginDirectory = path.join(
  repositoryRoot,
  "infrastructure/keycloak/themes/core/login",
);
const keycloakEmailDirectory = path.join(
  repositoryRoot,
  "infrastructure/keycloak/themes/core/email",
);
const brand = JSON.parse(
  await readFile(
    path.join(repositoryRoot, "packages/shared/src/platform_shared/brand.json"),
    "utf8",
  ),
);
const { geometry } = brand;

function xml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function ftl(value) {
  return String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}

function symbolPaths(color = "currentColor", solidClass = "") {
  const solidClassAttribute = solidClass ? ` class="${xml(solidClass)}"` : "";
  return `<path d="${xml(geometry.outer_path)}" fill="none" stroke="${xml(color)}" stroke-linejoin="round" stroke-width="${geometry.stroke_width}"/><path d="${xml(geometry.inner_path)}"${solidClassAttribute} fill="${xml(color)}"/>`;
}

function iconSvg(color = "currentColor", width = 100, height = 100) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${xml(geometry.view_box)}" fill="none">${symbolPaths(color)}</svg>`;
}

function wordmarkSvg(color = "currentColor") {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 80" fill="none"><svg x="0" y="0" width="80" height="80" viewBox="${xml(geometry.view_box)}">${symbolPaths(color)}</svg><text x="92" y="49" fill="${xml(color)}" font-family="Inter,Arial,sans-serif" font-size="26" font-weight="700">${xml(brand.name)}</text></svg>`;
}

function fullWordmarkSvg(color = "#09090B") {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="600" viewBox="0 0 1800 600" fill="none"><svg x="350" y="50" width="500" height="500" viewBox="${xml(geometry.view_box)}">${symbolPaths(color)}</svg><text x="950" y="370" fill="${xml(color)}" font-family="Inter,Arial,sans-serif" font-size="260" font-weight="700">${xml(brand.name)}</text></svg>`;
}

function descriptorLockupSvg(
  subtitle,
  color = "currentColor",
  width = 620,
  height = 120,
) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 620 120" fill="none"><svg x="0" y="10" width="100" height="100" viewBox="${xml(geometry.view_box)}">${symbolPaths(color)}</svg><text x="130" y="58" fill="${xml(color)}" font-family="Inter,Arial,sans-serif" font-size="36" font-weight="700">${xml(brand.name)}</text><text x="130" y="94" fill="${xml(color)}" font-family="Inter,Arial,sans-serif" font-size="18">${xml(subtitle)}</text></svg>`;
}

function stackedLockupSvg(color = "currentColor", width = 320, height = 300) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 320 300" fill="none"><svg x="110" y="0" width="100" height="100" viewBox="${xml(geometry.view_box)}">${symbolPaths(color)}</svg><text x="160" y="170" text-anchor="middle" fill="${xml(color)}" font-family="Inter,Arial,sans-serif" font-size="42" font-weight="700">${xml(brand.name)}</text><text x="160" y="210" text-anchor="middle" fill="${xml(color)}" font-family="Inter,Arial,sans-serif" font-size="18">${xml(brand.descriptor)}</text></svg>`;
}

function faviconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${xml(geometry.view_box)}" fill="none"><style>.outer{stroke:#09090b}.inner{fill:#09090b}@media(prefers-color-scheme:dark){.outer{stroke:#fff}.inner{fill:#fff}}</style><path class="outer" d="${xml(geometry.outer_path)}" stroke-width="${geometry.stroke_width}" stroke-linejoin="round"/><path class="inner" d="${xml(geometry.inner_path)}"/></svg>`;
}

function appIconSvg(size, maskable = false) {
  const scale = maskable ? 0.6 : 1;
  const translate = (100 - 100 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" rx="${maskable ? 0 : 12}" fill="#09090B"/><g transform="translate(${translate} ${translate}) scale(${scale})">${symbolPaths("#FFFFFF")}</g></svg>`;
}

function wrapText(text, maxLength) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxLength && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function socialPreviewSvg(mode) {
  const light = mode === "light";
  const background = light ? "#FFFFFF" : "#09090B";
  const foreground = light ? "#09090B" : "#FFFFFF";
  const muted = light ? "#52525B" : "#A1A1AA";
  const marketingLines = wrapText(brand.marketing_message, 70);
  const marketingMarkup = marketingLines
    .map(
      (line, index) =>
        `<text x="76" y="${480 + index * 36}" fill="${muted}" font-family="Inter,Arial,sans-serif" font-size="23">${xml(line)}</text>`,
    )
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" fill="none"><rect width="1200" height="630" fill="${background}"/><svg x="76" y="72" width="88" height="88" viewBox="${xml(geometry.view_box)}">${symbolPaths(foreground)}</svg><text x="190" y="139" fill="${foreground}" font-family="Inter,Arial,sans-serif" font-size="64" font-weight="700">${xml(brand.name)}</text><text x="76" y="320" fill="${foreground}" font-family="Inter,Arial,sans-serif" font-size="48" font-weight="600">${xml(brand.descriptor)}</text><text x="76" y="394" fill="${foreground}" font-family="Inter,Arial,sans-serif" font-size="34">${xml(brand.motto)}</text>${marketingMarkup}</svg>`;
}

async function writeAsset(fileName, content) {
  await writeFile(path.join(brandingDirectory, fileName), content);
}

async function renderPng(page, content, width, height, outputPath) {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<!doctype html><html><head><style>html,body{margin:0;width:100%;height:100%;background:transparent}body{display:flex;align-items:center;justify-content:center}svg{display:block}</style></head><body>${content}</body></html>`,
    { waitUntil: "load" },
  );
  await page.screenshot({
    path: outputPath,
    omitBackground: true,
    fullPage: false,
  });
}

async function writeIco(fileNames) {
  const pngs = await Promise.all(
    fileNames.map((fileName) =>
      readFile(path.join(brandingDirectory, fileName)),
    ),
  );
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  fileNames.forEach((fileName, index) => {
    const size = Number(fileName.match(/favicon-(\d+)x\d+\.png/)?.[1]);
    const entryOffset = 6 + index * 16;
    header.writeUInt8(size === 256 ? 0 : size, entryOffset);
    header.writeUInt8(size === 256 ? 0 : size, entryOffset + 1);
    header.writeUInt8(0, entryOffset + 2);
    header.writeUInt8(0, entryOffset + 3);
    header.writeUInt16LE(1, entryOffset + 4);
    header.writeUInt16LE(32, entryOffset + 6);
    header.writeUInt32LE(pngs[index].length, entryOffset + 8);
    header.writeUInt32LE(offset, entryOffset + 12);
    offset += pngs[index].length;
  });
  await writeFile(
    path.join(brandingDirectory, "favicon.ico"),
    Buffer.concat([header, ...pngs]),
  );
}

const brandSymbolTemplate = `<#macro icon className="core-brand-mark" solidClass="core-brand-solid" width=32 height=32 x=0 y=0>\n<svg aria-hidden="true" class="\${className}" width="\${width}" height="\${height}" x="\${x}" y="\${y}" viewBox="${ftl(geometry.view_box)}">\n  <path d="${ftl(geometry.outer_path)}"/>\n  <path class="\${solidClass}" d="${ftl(geometry.inner_path)}"/>\n</svg>\n</#macro>\n`;
const brandCopyTemplate = `<#assign name="${ftl(brand.name)}">\n<#assign descriptor="${ftl(brand.descriptor)}">\n<#assign motto="${ftl(brand.motto)}">\n<#assign marketingMessage="${ftl(brand.marketing_message)}">\n`;

await mkdir(brandingDirectory, { recursive: true });
await mkdir(path.join(keycloakLoginDirectory, "components"), {
  recursive: true,
});
await mkdir(path.join(keycloakLoginDirectory, "resources/img"), {
  recursive: true,
});
await mkdir(path.join(keycloakEmailDirectory, "resources"), {
  recursive: true,
});
await mkdir(path.join(keycloakEmailDirectory, "html"), { recursive: true });

await writeAsset("core-icon.svg", iconSvg());
await writeAsset("core-icon-black.svg", iconSvg("#09090B"));
await writeAsset("core-icon-white.svg", iconSvg("#FFFFFF"));
await writeAsset("core-logo.svg", iconSvg());
await writeAsset("core-logo-black.svg", iconSvg("#09090B"));
await writeAsset("core-logo-white.svg", iconSvg("#FFFFFF"));
await writeAsset("core-wordmark.svg", wordmarkSvg());
await writeAsset("core-wordmark-black.svg", wordmarkSvg("#09090B"));
await writeAsset("core-wordmark-white.svg", wordmarkSvg("#FFFFFF"));
await writeAsset(
  "core-with-descriptor.svg",
  descriptorLockupSvg(brand.descriptor),
);
await writeAsset("core-with-motto.svg", descriptorLockupSvg(brand.motto));
await writeAsset("core-stacked.svg", stackedLockupSvg());
await writeAsset("favicon.svg", faviconSvg());

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  for (const [fileName, size] of [
    ["core-icon-1024.png", 1024],
    ["core-logo-black.png", 1024],
    ["core-logo-white.png", 1024],
  ]) {
    const color = fileName.endsWith("-black.png") ? "#09090B" : "#FFFFFF";
    await renderPng(
      page,
      iconSvg(color, size, size),
      size,
      size,
      path.join(brandingDirectory, fileName),
    );
  }
  for (const [fileName, color] of [
    ["core-wordmark-black.png", "#09090B"],
    ["core-wordmark-white.png", "#FFFFFF"],
  ]) {
    await renderPng(
      page,
      fullWordmarkSvg(color),
      1800,
      600,
      path.join(brandingDirectory, fileName),
    );
  }
  for (const [fileName, subtitle, color] of [
    ["core-with-descriptor-black.png", brand.descriptor, "#09090B"],
    ["core-with-descriptor-white.png", brand.descriptor, "#FFFFFF"],
    ["core-with-motto-black.png", brand.motto, "#09090B"],
    ["core-with-motto-white.png", brand.motto, "#FFFFFF"],
  ]) {
    await renderPng(
      page,
      descriptorLockupSvg(subtitle, color, 1240, 240),
      1240,
      240,
      path.join(brandingDirectory, fileName),
    );
  }
  for (const [fileName, color] of [
    ["core-stacked-black.png", "#09090B"],
    ["core-stacked-white.png", "#FFFFFF"],
  ]) {
    await renderPng(
      page,
      stackedLockupSvg(color, 640, 600),
      640,
      600,
      path.join(brandingDirectory, fileName),
    );
  }
  for (const [fileName, mode] of [
    ["og-image-dark.png", "dark"],
    ["og-image-light.png", "light"],
  ]) {
    await renderPng(
      page,
      socialPreviewSvg(mode),
      1200,
      630,
      path.join(brandingDirectory, fileName),
    );
  }
  for (const size of [16, 32, 48]) {
    await renderPng(
      page,
      appIconSvg(size),
      size,
      size,
      path.join(brandingDirectory, `favicon-${size}x${size}.png`),
    );
  }
  for (const [fileName, size, maskable] of [
    ["icon-192.png", 192, false],
    ["icon-512.png", 512, false],
    ["maskable-icon-512.png", 512, true],
    ["apple-touch-icon.png", 180, false],
  ]) {
    await renderPng(
      page,
      appIconSvg(size, maskable),
      size,
      size,
      path.join(brandingDirectory, fileName),
    );
  }
} finally {
  await browser.close();
}

await writeIco(["favicon-16x16.png", "favicon-32x32.png", "favicon-48x48.png"]);
await writeFile(
  path.join(repositoryRoot, "apps/dashboard/public/manifest.webmanifest"),
  `${JSON.stringify(
    {
      name: brand.name,
      short_name: brand.name,
      description: brand.descriptor,
      start_url: "/",
      scope: "/",
      display: "standalone",
      background_color: "#09090B",
      theme_color: "#09090B",
      icons: [
        {
          src: brand.assets.icon_192,
          sizes: "192x192",
          type: "image/png",
          purpose: "any",
        },
        {
          src: brand.assets.icon_512,
          sizes: "512x512",
          type: "image/png",
          purpose: "any",
        },
        {
          src: brand.assets.maskable_icon_512,
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ],
    },
    null,
    2,
  )}\n`,
);
await writeFile(
  path.join(keycloakLoginDirectory, "components/brand-symbol.ftl"),
  brandSymbolTemplate,
);
await writeFile(
  path.join(keycloakLoginDirectory, "components/brand-copy.ftl"),
  brandCopyTemplate,
);
await writeFile(
  path.join(keycloakEmailDirectory, "html/brand-copy.ftl"),
  brandCopyTemplate,
);
await writeFile(
  path.join(keycloakLoginDirectory, "resources/img/core-icon-black.svg"),
  iconSvg("#09090B"),
);
await writeFile(
  path.join(keycloakLoginDirectory, "resources/img/core-icon-white.svg"),
  iconSvg("#FFFFFF"),
);
await copyFile(
  path.join(brandingDirectory, "core-wordmark-black.png"),
  path.join(keycloakEmailDirectory, "resources/core-wordmark-black.png"),
);

console.log(
  "Exported canonical Core branding assets and Keycloak theme fragments.",
);
