import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "../../..");
const dashboardDirectory = path.join(repositoryRoot, "apps/dashboard");
const publicDirectory = path.join(dashboardDirectory, "public");
const brandingDirectory = path.join(publicDirectory, "branding");
const brand = JSON.parse(
  await readFile(
    path.join(repositoryRoot, "packages/shared/src/platform_shared/brand.json"),
    "utf8",
  ),
);
const failures = [];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

async function read(relativePath) {
  return readFile(path.join(repositoryRoot, relativePath), "utf8");
}

function pngDimensions(buffer) {
  assert(
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "Invalid PNG signature",
  );
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

for (const [assetName, assetPath] of Object.entries(brand.assets)) {
  if (!assetPath.startsWith("/branding/")) {
    failures.push(`Brand asset ${assetName} must use a /branding/ path`);
    continue;
  }
  try {
    await stat(path.join(publicDirectory, assetPath.slice(1)));
  } catch {
    failures.push(`Missing brand asset: ${assetPath}`);
  }
}

for (const [fileName, expected] of [
  ["icon-192.png", [192, 192]],
  ["icon-512.png", [512, 512]],
  ["maskable-icon-512.png", [512, 512]],
  ["apple-touch-icon.png", [180, 180]],
  ["og-image-dark.png", [1200, 630]],
  ["og-image-light.png", [1200, 630]],
  ["core-logo-black.png", [1024, 1024]],
  ["core-logo-white.png", [1024, 1024]],
  ["core-wordmark-black.png", [1800, 600]],
  ["core-wordmark-white.png", [1800, 600]],
  ["core-with-descriptor-black.png", [1240, 240]],
  ["core-with-descriptor-white.png", [1240, 240]],
  ["core-with-motto-black.png", [1240, 240]],
  ["core-with-motto-white.png", [1240, 240]],
  ["core-stacked-black.png", [640, 600]],
  ["core-stacked-white.png", [640, 600]],
]) {
  try {
    const dimensions = pngDimensions(
      await readFile(path.join(brandingDirectory, fileName)),
    );
    assert(
      dimensions.width === expected[0] && dimensions.height === expected[1],
      `${fileName} must be ${expected[0]}x${expected[1]}`,
    );
  } catch (error) {
    failures.push(
      `Could not validate ${fileName}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

try {
  const icon = await readFile(path.join(brandingDirectory, "favicon.ico"));
  const expectedSizes = [16, 32, 48];
  assert(
    icon.readUInt16LE(0) === 0 &&
      icon.readUInt16LE(2) === 1 &&
      icon.readUInt16LE(4) === expectedSizes.length,
    "favicon.ico must contain three PNG-backed icon sizes",
  );
  expectedSizes.forEach((size, index) => {
    const entryOffset = 6 + index * 16;
    const declaredWidth = icon.readUInt8(entryOffset) || 256;
    const declaredHeight = icon.readUInt8(entryOffset + 1) || 256;
    const frameLength = icon.readUInt32LE(entryOffset + 8);
    const frameOffset = icon.readUInt32LE(entryOffset + 12);
    const frame = icon.subarray(frameOffset, frameOffset + frameLength);
    const dimensions = pngDimensions(frame);
    assert(
      declaredWidth === size &&
        declaredHeight === size &&
        dimensions.width === size &&
        dimensions.height === size,
      `favicon.ico must contain a valid ${size}x${size} PNG frame`,
    );
    assert(
      frameOffset + frameLength <= icon.length,
      `favicon.ico ${size}x${size} frame must be complete`,
    );
  });
} catch (error) {
  failures.push(
    `Could not validate favicon.ico: ${error instanceof Error ? error.message : String(error)}`,
  );
}

try {
  const webManifest = JSON.parse(
    await readFile(path.join(publicDirectory, "manifest.webmanifest"), "utf8"),
  );
  assert(
    webManifest.name === brand.name,
    "PWA name must match the canonical brand",
  );
  assert(
    webManifest.description === brand.descriptor,
    "PWA description must match the canonical descriptor",
  );
  assert(
    webManifest.icons.some((icon) => icon.purpose === "maskable"),
    "PWA manifest must include a maskable icon",
  );
  assert(
    webManifest.start_url === "/" &&
      webManifest.scope === "/" &&
      webManifest.display === "standalone" &&
      webManifest.theme_color === "#09090B" &&
      webManifest.background_color === "#09090B",
    "PWA manifest must preserve the configured Core app shell",
  );
} catch (error) {
  failures.push(
    `Could not validate the PWA manifest: ${error instanceof Error ? error.message : String(error)}`,
  );
}

const svgPaths = await Promise.all(
  ["core-icon.svg", "core-logo-black.svg", "core-logo-white.svg"].map(
    (fileName) => readFile(path.join(brandingDirectory, fileName), "utf8"),
  ),
);
for (const svg of svgPaths) {
  assert(
    svg.includes(brand.geometry.outer_path) &&
      svg.includes(brand.geometry.inner_path),
    "Exported brand symbols must match canonical geometry",
  );
}

const [
  layout,
  dockerfile,
  loginTemplate,
  networkTemplate,
  emailTemplate,
  brandSymbol,
  brandCopy,
  emailBrandCopy,
] = await Promise.all([
  read("apps/dashboard/src/app/layout.tsx"),
  read("apps/dashboard/Dockerfile"),
  read("infrastructure/keycloak/themes/core/login/template.ftl"),
  read("infrastructure/keycloak/themes/core/login/components/data-network.ftl"),
  read("infrastructure/keycloak/themes/core/email/html/template.ftl"),
  read("infrastructure/keycloak/themes/core/login/components/brand-symbol.ftl"),
  read("infrastructure/keycloak/themes/core/login/components/brand-copy.ftl"),
  read("infrastructure/keycloak/themes/core/email/html/brand-copy.ftl"),
]);
assert(
  layout.includes("BRAND.description") &&
    layout.includes("BRAND.marketing_message"),
  "Dashboard metadata must consume the canonical brand manifest",
);
assert(
  layout.includes("NEXT_PUBLIC_APP_URL") &&
    layout.includes("robots: { index: false"),
  "Dashboard metadata must use the optional origin and default to noindex",
);
assert(
  dockerfile.includes("COPY packages/shared packages/shared"),
  "Dashboard Docker build must include the shared brand manifest",
);
assert(
  loginTemplate.includes("brand.motto") &&
    loginTemplate.includes("brand.marketingMessage") &&
    loginTemplate.includes("brandSymbol.icon"),
  "Keycloak login must consume canonical brand copy and geometry",
);
assert(
  networkTemplate.includes("brandSymbol.icon"),
  "Keycloak network illustration must consume canonical brand geometry",
);
assert(
  emailTemplate.includes("core-wordmark-black.png") &&
    !emailTemplate.includes("<svg"),
  "Keycloak email branding must use an email-compatible PNG",
);
assert(
  brandSymbol.includes(brand.geometry.outer_path) &&
    brandSymbol.includes(brand.geometry.inner_path) &&
    brandCopy.includes(brand.name) &&
    brandCopy.includes(brand.descriptor) &&
    brandCopy.includes(brand.motto) &&
    emailBrandCopy.includes(brand.name) &&
    emailBrandCopy.includes(brand.descriptor) &&
    emailBrandCopy.includes(brand.motto),
  "Generated Keycloak fragments must match the canonical brand manifest",
);

if (failures.length > 0) {
  console.error("Core brand audit failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(
    "Core brand audit passed: canonical identity, assets, metadata, and Keycloak themes are aligned.",
  );
}
