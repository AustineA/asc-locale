#!/usr/bin/env node

/**
 * App Store Connect Metadata Manager
 *
 * Zero-dependency Node.js script for managing App Store metadata.
 * Handles downloading and uploading metadata, subscriptions, and screenshots
 * via the App Store Connect API. Translation is handled by Claude directly.
 *
 * Usage:
 *   node scripts/asc-metadata.mjs setup                # Download metadata from ASC
 *   node scripts/asc-metadata.mjs upload               # Upload app metadata
 *   node scripts/asc-metadata.mjs upload-subs          # Upload subscription metadata
 *   node scripts/asc-metadata.mjs organize-screenshots # Organize screenshots
 *   node scripts/asc-metadata.mjs upload-screenshots   # Upload screenshots
 *
 * Config: .asc-config.json in project root
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, copyFileSync } from "fs";
import { join, dirname, resolve } from "path";
import { createSign, createHash } from "crypto";
import { fileURLToPath } from "url";
import { execSync } from "child_process";

// ─── CONFIG ───

const __filename = fileURLToPath(import.meta.url);
const PROJECT_ROOT = resolve(dirname(__filename), "..");
const METADATA_PATH = join(PROJECT_ROOT, "fastlane", "metadata");
const CONFIG_PATH = join(PROJECT_ROOT, ".asc-config.json");

function loadConfig() {
  if (!existsSync(CONFIG_PATH)) {
    console.error(`\n❌ Config file not found: .asc-config.json`);
    console.error(`\nCreate it in your project root with:\n`);
    console.error(JSON.stringify({
      bundleId: "com.example.myapp",
      keyId: "YOUR_KEY_ID",
      issuerId: "YOUR_ISSUER_ID",
      keyPath: "~/.appstoreconnect/AuthKey_YOUR_KEY_ID.p8"
    }, null, 2));
    process.exit(1);
  }

  const raw = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
  return {
    bundleId: raw.bundleId,
    keyId: raw.keyId,
    issuerId: raw.issuerId,
    keyPath: raw.keyPath.replace(/^~/, process.env.HOME),
  };
}

const CONFIG = loadConfig();

const LANGUAGES = {
  "en-US": "English",
  "es-ES": "Spanish",
  "de-DE": "German",
  "fr-FR": "French",
  it: "Italian",
  ja: "Japanese",
  ko: "Korean",
  "nl-NL": "Dutch",
  pl: "Polish",
  "pt-BR": "Brazilian Portuguese",
  ro: "Romanian",
  ru: "Russian",
  th: "Thai",
  tr: "Turkish",
  uk: "Ukrainian",
  vi: "Vietnamese",
};

// ─── ASC API AUTH (JWT) ───

function generateJWT() {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: CONFIG.keyId, typ: "JWT" };
  const payload = {
    iss: CONFIG.issuerId,
    iat: now,
    exp: now + 1200,
    aud: "appstoreconnect-v1",
  };

  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const signingInput = `${encode(header)}.${encode(payload)}`;

  const key = readFileSync(CONFIG.keyPath, "utf8");
  const sign = createSign("SHA256");
  sign.update(signingInput);
  const derSig = sign.sign({ key, dsaEncoding: "ieee-p1363" });

  return `${signingInput}.${derSig.toString("base64url")}`;
}

// ─── ASC API CLIENT ───

let _token = null;
function getToken() {
  if (!_token) _token = generateJWT();
  return _token;
}

async function ascRequest(method, path, body = null) {
  const url = `https://api.appstoreconnect.apple.com/${path}`;
  const opts = {
    method,
    headers: {
      Authorization: `Bearer ${getToken()}`,
      "Content-Type": "application/json",
    },
  };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(url, opts);
  if (res.status === 204) return {};

  const data = await res.json();
  if (!res.ok) {
    const errors = data.errors?.map((e) => e.detail).join(", ") || res.statusText;
    throw new Error(`ASC API ${method} ${path}: ${errors}`);
  }
  return data;
}

const ascGet = (path) => ascRequest("GET", path);
const ascPost = (path, body) => ascRequest("POST", path, body);
const ascPatch = (path, body) => ascRequest("PATCH", path, body);

// ─── FILE HELPERS ───

function ensureDir(dir) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function readMeta(locale, file) {
  const p = join(METADATA_PATH, locale, file);
  if (!existsSync(p)) return null;
  return readFileSync(p, "utf8").trim();
}

function writeMeta(locale, file, content) {
  ensureDir(join(METADATA_PATH, locale, dirname(file)));
  writeFileSync(join(METADATA_PATH, locale, file), content);
}

function getSubdirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory());
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── SETUP: Download metadata from ASC ───

async function setup() {
  console.log("📥 Downloading metadata from App Store Connect...\n");

  const appsRes = await ascGet(`v1/apps?filter[bundleId]=${CONFIG.bundleId}`);
  const app = appsRes.data?.[0];
  if (!app) throw new Error(`App not found: ${CONFIG.bundleId}`);
  console.log(`Found app: ${app.attributes.name} (${app.attributes.bundleId})\n`);

  // Get latest version
  const versionsRes = await ascGet(`v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=1`);
  const version = versionsRes.data?.[0];
  if (!version) throw new Error("No App Store version found");
  console.log(`Version: ${version.attributes.versionString}\n`);

  // Version localizations (description, keywords, whatsNew, promotionalText)
  const versionLocsRes = await ascGet(`v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`);
  for (const loc of versionLocsRes.data) {
    const locale = loc.attributes.locale;
    const attrs = loc.attributes;
    console.log(`  📄 ${locale}`);
    if (attrs.description) writeMeta(locale, "description.txt", attrs.description);
    if (attrs.keywords) writeMeta(locale, "keywords.txt", attrs.keywords);
    if (attrs.whatsNew) writeMeta(locale, "release_notes.txt", attrs.whatsNew);
    if (attrs.promotionalText) writeMeta(locale, "promotional_text.txt", attrs.promotionalText);
  }

  // App info localizations (subtitle, name)
  const appInfosRes = await ascGet(`v1/apps/${app.id}/appInfos`);
  const appInfo = appInfosRes.data?.[0];
  if (appInfo) {
    const infoLocsRes = await ascGet(`v1/appInfos/${appInfo.id}/appInfoLocalizations`);
    for (const loc of infoLocsRes.data) {
      const locale = loc.attributes.locale;
      if (loc.attributes.subtitle) writeMeta(locale, "subtitle.txt", loc.attributes.subtitle);
      if (loc.attributes.name) writeMeta(locale, "name.txt", loc.attributes.name);
    }
  }

  // Subscriptions
  console.log("\n📦 Fetching subscriptions...");
  try {
    const groupsRes = await ascGet(`v1/apps/${app.id}/subscriptionGroups`);
    for (const group of groupsRes.data || []) {
      const groupName = group.attributes.referenceName;
      console.log(`  Group: ${groupName}`);

      const groupLocsRes = await ascGet(`v1/subscriptionGroups/${group.id}/subscriptionGroupLocalizations`);
      for (const loc of groupLocsRes.data || []) {
        if (loc.attributes.name) writeMeta(loc.attributes.locale, `subscription_groups/${groupName}/display_name.txt`, loc.attributes.name);
      }

      const subsRes = await ascGet(`v1/subscriptionGroups/${group.id}/subscriptions`);
      for (const sub of subsRes.data || []) {
        const productId = sub.attributes.productId;
        console.log(`    Subscription: ${productId}`);
        const subLocsRes = await ascGet(`v1/subscriptions/${sub.id}/subscriptionLocalizations`);
        for (const loc of subLocsRes.data || []) {
          const basePath = `subscription_groups/${groupName}/${productId}`;
          if (loc.attributes.name) writeMeta(loc.attributes.locale, `${basePath}/display_name.txt`, loc.attributes.name);
          if (loc.attributes.description) writeMeta(loc.attributes.locale, `${basePath}/description.txt`, loc.attributes.description);
        }
      }
    }
  } catch (e) {
    console.log(`  No subscriptions found or error: ${e.message}`);
  }

  console.log("\n✅ Setup complete! Check fastlane/metadata/");
}

// ─── UPLOAD: App metadata via Fastlane deliver ───
// Fastlane handles all metadata upload (description, keywords, release notes,
// promotional text, name, subtitle) including creating new locale combinations.

async function uploadMetadata() {
  console.log("📤 Uploading metadata via Fastlane deliver...\n");

  try {
    execSync('eval "$(mise activate bash 2>/dev/null)" && bundle exec fastlane ios upload_metadata 2>&1', {
      cwd: PROJECT_ROOT,
      stdio: "inherit",
      shell: "/bin/zsh",
    });
  } catch (e) {
    console.error("\n❌ Fastlane deliver failed. Make sure fastlane is installed (bundle install).");
    process.exit(1);
  }
}

// ─── UPLOAD: Subscriptions via ASC API ───
// Fastlane/Spaceship doesn't support subscription localizations,
// so we use the raw App Store Connect API.

async function uploadSubscriptions() {
  console.log("📤 Uploading subscription metadata via ASC API...\n");

  const appsRes = await ascGet(`v1/apps?filter[bundleId]=${CONFIG.bundleId}`);
  const app = appsRes.data?.[0];
  if (!app) throw new Error(`App not found: ${CONFIG.bundleId}`);
  console.log(`Found app: ${app.attributes.name}\n`);

  const allLocales = Object.keys(LANGUAGES);
  const groupsRes = await ascGet(`v1/apps/${app.id}/subscriptionGroups`);

  for (const group of groupsRes.data || []) {
    const groupId = group.id;
    const groupName = group.attributes.referenceName;
    console.log(`📦 Processing group: ${groupName}`);

    const groupLocsRes = await ascGet(`v1/subscriptionGroups/${groupId}/subscriptionGroupLocalizations`);
    const groupLocs = groupLocsRes.data || [];

    for (const locale of allLocales) {
      const displayName = readMeta(locale, `subscription_groups/${groupName}/display_name.txt`);
      if (!displayName) continue;

      const existingLoc = groupLocs.find((l) => l.attributes.locale === locale);
      try {
        if (existingLoc) {
          await ascPatch(`v1/subscriptionGroupLocalizations/${existingLoc.id}`, {
            data: { type: "subscriptionGroupLocalizations", id: existingLoc.id, attributes: { name: displayName } },
          });
        } else {
          await ascPost("v1/subscriptionGroupLocalizations", {
            data: {
              type: "subscriptionGroupLocalizations",
              attributes: { name: displayName, locale },
              relationships: { subscriptionGroup: { data: { type: "subscriptionGroups", id: groupId } } },
            },
          });
        }
        console.log(`    ✅ Group ${locale}`);
      } catch (e) {
        console.log(`    ❌ Group ${locale}: ${e.message}`);
      }
      await sleep(200);
    }

    const subsRes = await ascGet(`v1/subscriptionGroups/${groupId}/subscriptions`);
    for (const sub of subsRes.data || []) {
      const subId = sub.id;
      const productId = sub.attributes.productId;
      console.log(`  🔄 Subscription: ${productId}`);

      const subLocsRes = await ascGet(`v1/subscriptions/${subId}/subscriptionLocalizations`);
      const existingLocs = subLocsRes.data || [];

      for (const locale of allLocales) {
        const name = readMeta(locale, `subscription_groups/${groupName}/${productId}/display_name.txt`);
        const description = readMeta(locale, `subscription_groups/${groupName}/${productId}/description.txt`);
        if (!name && !description) continue;

        const existingLoc = existingLocs.find((l) => l.attributes.locale === locale);
        const attrs = {};
        if (name) attrs.name = name;
        if (description) attrs.description = description;

        try {
          if (existingLoc) {
            await ascPatch(`v1/subscriptionLocalizations/${existingLoc.id}`, {
              data: { type: "subscriptionLocalizations", id: existingLoc.id, attributes: attrs },
            });
          } else {
            await ascPost("v1/subscriptionLocalizations", {
              data: {
                type: "subscriptionLocalizations",
                attributes: { ...attrs, locale },
                relationships: { subscription: { data: { type: "subscriptions", id: subId } } },
              },
            });
          }
          console.log(`    ✅ ${locale}`);
        } catch (e) {
          console.log(`    ❌ ${locale}: ${e.message}`);
        }
        await sleep(200);
      }
    }
  }

  console.log("\n🎉 Subscription upload complete!");
}

// ─── SCREENSHOTS ───

const SCREENSHOTS_PATH = join(PROJECT_ROOT, "fastlane", "screenshots");
const TRANSLATED_PATH = join(PROJECT_ROOT, "fastlane", "Translated");

const SCREENSHOT_LOCALE_MAP = {
  en: "en-US", de: "de-DE", es: "es-ES", fr: "fr-FR", it: "it",
  ja: "ja", ko: "ko", nl: "nl-NL", pl: "pl", pt: "pt-BR",
  ro: "ro", ru: "ru", th: "th", tr: "tr", uk: "uk", vi: "vi",
};

const DEVICE_FOLDER_MAP = {
  iphone55: "APP_IPHONE_55", iphone58: "APP_IPHONE_58",
  iphone61: "APP_IPHONE_61", iphone65: "APP_IPHONE_65",
  iphone67: "APP_IPHONE_67", iphone69: "APP_IPHONE_69",
  ipadpro129: "APP_IPAD_PRO_129", ipadpro11: "APP_IPAD_PRO_3GEN_11",
  ipadpro3gen129: "APP_IPAD_PRO_3GEN_129",
};

async function organizeScreenshots() {
  const deviceArg = process.argv[3] || "iphone67";
  const deviceType = DEVICE_FOLDER_MAP[deviceArg] ? deviceArg : "iphone67";

  console.log(`📂 Organizing screenshots (device: ${deviceType})...\n`);

  if (!existsSync(TRANSLATED_PATH)) {
    console.log(`No Translated/ directory at ${TRANSLATED_PATH}`);
    console.log('Place screenshots named like: 01 - MyApp(de).jpg');
    return;
  }

  const files = readdirSync(TRANSLATED_PATH).filter((f) => /\.(jpg|jpeg|png)$/i.test(f));
  let copied = 0;

  for (const file of files) {
    if (/-\d+\.\w+$/.test(file)) continue;

    const match = file.match(/^(\d+)\s*-\s*.+\((\w+)\)\.(jpg|jpeg|png)$/i);
    if (!match) { console.log(`  ⏭️  Skipping ${file}`); continue; }

    const [, order, localeKey, ext] = match;
    const targetLocale = SCREENSHOT_LOCALE_MAP[localeKey.toLowerCase()];
    if (!targetLocale) { console.log(`  ⚠️  Unknown locale '${localeKey}'`); continue; }

    const targetDir = join(SCREENSHOTS_PATH, targetLocale, deviceType);
    ensureDir(targetDir);
    copyFileSync(join(TRANSLATED_PATH, file), join(targetDir, `${parseInt(order)}.${ext.toLowerCase()}`));
    console.log(`  ✅ ${file} -> ${targetLocale}/${deviceType}/${parseInt(order)}.${ext.toLowerCase()}`);
    copied++;
  }

  console.log(`\n🎉 Organized ${copied} screenshots!`);
}

async function uploadScreenshots() {
  const overwrite = process.argv.includes("--overwrite");
  console.log(`📤 Uploading screenshots...${overwrite ? " (overwrite)" : ""}\n`);

  if (!existsSync(SCREENSHOTS_PATH)) {
    console.log("No screenshots/ directory. Run organize-screenshots first.");
    return;
  }

  const appsRes = await ascGet(`v1/apps?filter[bundleId]=${CONFIG.bundleId}`);
  const app = appsRes.data?.[0];
  if (!app) throw new Error(`App not found: ${CONFIG.bundleId}`);

  const versionsRes = await ascGet(
    `v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&filter[appStoreState]=PREPARE_FOR_SUBMISSION,READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,DEVELOPER_REJECTED&limit=1`
  );
  let version = versionsRes.data?.[0];
  if (!version) {
    const all = await ascGet(`v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS&limit=1`);
    version = all.data?.[0];
  }
  if (!version) throw new Error("No App Store version found");
  console.log(`Version: ${version.attributes.versionString}\n`);

  const versionLocsRes = await ascGet(`v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`);
  const locMap = {};
  for (const loc of versionLocsRes.data) locMap[loc.attributes.locale] = loc.id;

  for (const locale of getSubdirs(SCREENSHOTS_PATH)) {
    const locId = locMap[locale];
    if (!locId) { console.log(`  ⏭️  ${locale} (no localization)`); continue; }

    for (const deviceFolder of getSubdirs(join(SCREENSHOTS_PATH, locale))) {
      const displayType = DEVICE_FOLDER_MAP[deviceFolder];
      if (!displayType) { console.log(`  ⚠️  Unknown device: ${deviceFolder}`); continue; }

      console.log(`  📱 ${locale} / ${deviceFolder}`);

      // Get or create screenshot set
      const setsRes = await ascGet(`v1/appStoreVersionLocalizations/${locId}/appScreenshotSets`);
      let ssSet = setsRes.data?.find((s) => s.attributes.screenshotDisplayType === displayType);

      if (!ssSet) {
        const setRes = await ascPost("v1/appScreenshotSets", {
          data: {
            type: "appScreenshotSets",
            attributes: { screenshotDisplayType: displayType },
            relationships: { appStoreVersionLocalization: { data: { type: "appStoreVersionLocalizations", id: locId } } },
          },
        });
        ssSet = setRes.data;
      }

      const existingRes = await ascGet(`v1/appScreenshotSets/${ssSet.id}/appScreenshots`);
      const existing = existingRes.data || [];

      if (overwrite && existing.length > 0) {
        console.log(`    Deleting ${existing.length} existing...`);
        for (const ss of existing) {
          try { await ascRequest("DELETE", `v1/appScreenshots/${ss.id}`); } catch {}
          await sleep(300);
        }
      } else if (!overwrite && existing.length > 0) {
        console.log(`    ⏭️  ${existing.length} exist (use --overwrite)`);
        continue;
      }

      const devicePath = join(SCREENSHOTS_PATH, locale, deviceFolder);
      const images = readdirSync(devicePath)
        .filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
        .sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0));

      for (const img of images) {
        const buf = readFileSync(join(devicePath, img));
        const md5 = createHash("md5").update(buf).digest("hex");
        console.log(`    📸 ${img} (${(buf.length / 1024).toFixed(0)} KB)...`);

        try {
          const reserveRes = await ascPost("v1/appScreenshots", {
            data: {
              type: "appScreenshots",
              attributes: { fileName: img, fileSize: buf.length },
              relationships: { appScreenshotSet: { data: { type: "appScreenshotSets", id: ssSet.id } } },
            },
          });

          for (const op of reserveRes.data.attributes.uploadOperations) {
            const headers = {};
            for (const h of op.requestHeaders) headers[h.name] = h.value;
            const res = await fetch(op.url, { method: op.method, headers, body: buf.subarray(op.offset, op.offset + op.length) });
            if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
          }

          await ascPatch(`v1/appScreenshots/${reserveRes.data.id}`, {
            data: { type: "appScreenshots", id: reserveRes.data.id, attributes: { uploaded: true, sourceFileChecksum: md5 } },
          });
          console.log(`    ✅ ${img}`);
        } catch (e) {
          console.log(`    ❌ ${img}: ${e.message}`);
        }
        await sleep(500);
      }
    }
  }

  console.log("\n🎉 Screenshot upload complete!");
}

// ─── CLI ───

const command = process.argv[2];

const commands = {
  setup,
  upload: uploadMetadata,
  "upload-subs": uploadSubscriptions,
  "organize-screenshots": organizeScreenshots,
  "upload-screenshots": uploadScreenshots,
};

if (!command || !commands[command]) {
  console.log(`
App Store Connect Metadata Manager

Usage: node scripts/asc-metadata.mjs <command>

Commands:
  setup                  Download existing metadata from App Store Connect
  upload                 Upload all app metadata via Fastlane deliver
  upload-subs            Upload subscription metadata via ASC API
  organize-screenshots   Organize screenshots from Translated/ into screenshots/
  upload-screenshots     Upload screenshots via ASC API (--overwrite to replace)

Config: .asc-config.json (bundleId, keyId, issuerId, keyPath)
Translation: Handled by Claude directly — no API keys needed.
`);
  process.exit(1);
}

commands[command]().catch((e) => {
  console.error(`\n❌ Error: ${e.message}`);
  process.exit(1);
});
