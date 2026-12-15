import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const appDirectory = resolve(scriptDirectory, "..");
const assets = [
  [
    "../../dashboard/public/branding/core-wordmark-black.svg",
    "public/branding/core-wordmark-black.svg",
  ],
  [
    "../../dashboard/public/branding/core-wordmark-white.svg",
    "public/branding/core-wordmark-white.svg",
  ],
  [
    "../../dashboard/public/branding/core-icon.svg",
    "public/branding/core-icon.svg",
  ],
  ["../../dashboard/public/branding/favicon.svg", "public/favicon.svg"],
  [
    "../../dashboard/public/branding/og-image-light.png",
    "public/branding/og-image-light.png",
  ],
  [
    "../../../docs/frontend/screenshots/demo-dark-desktop.png",
    "public/previews/demo-dashboard.png",
  ],
  ["../src/app/maintenance.css", "public/maintenance.css"],
];

for (const [source, destination] of assets) {
  const sourcePath = resolve(scriptDirectory, source);
  const destinationPath = resolve(appDirectory, destination);
  mkdirSync(dirname(destinationPath), { recursive: true });
  copyFileSync(sourcePath, destinationPath);
}
