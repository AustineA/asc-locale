---
name: "asc-locale"
description: "Automates App Store metadata translation and uploading (including subscriptions and screenshots). Claude handles translations directly. Invoke when managing app store metadata, translating app listings, or uploading to App Store Connect."
---

# ASC Locale — App Store Metadata Automation

This skill manages App Store metadata: translation, upload, subscriptions, and screenshots. Claude handles all translations directly — no third-party API keys needed. A Node.js script + Fastlane handle App Store Connect operations.

**Skill directory:** This skill ships with installable templates in its `templates/` directory.

## Installation (First-Time Project Setup)

When invoked on a project that isn't set up yet, run through these steps automatically.

### Step 1: Find project info

```bash
# Get bundle ID from app.json or Xcode
cat app.json | grep bundleIdentifier
```

### Step 2: Check for App Store Connect API key

```bash
ls ~/.appstoreconnect/*.p8
```

If missing, tell the user:
> You need an App Store Connect API key. Go to https://appstoreconnect.apple.com/access/integrations/api, generate a key with Admin role, download the .p8 file, and save it to `~/.appstoreconnect/`. Then give me the Key ID and Issuer ID.

### Step 3: Create config file

Create `.asc-config.json` in the project root. Use the example at `<skill-directory>/templates/asc-config.example.json`. Replace placeholders with actual values.

Add to `.gitignore`:
```
.asc-config.json
```

### Step 4: Copy the script

```bash
mkdir -p scripts
cp <skill-directory>/templates/asc-metadata.mjs scripts/asc-metadata.mjs
```

### Step 5: Set up Fastlane

Copy templates if `Gemfile` and `fastlane/Fastfile` don't exist:

```bash
cp <skill-directory>/templates/Gemfile ./Gemfile
mkdir -p fastlane
cp <skill-directory>/templates/Fastfile fastlane/Fastfile
```

Then update `fastlane/Fastfile` — replace `YOUR_KEY_ID`, `YOUR_ISSUER_ID`, and the key path with actual values from `.asc-config.json`.

Install dependencies:
```bash
bundle install
```

### Step 6: Download existing metadata

```bash
node scripts/asc-metadata.mjs setup
```

This downloads all existing metadata from App Store Connect into `fastlane/metadata/`.

## Translation Workflow

**Claude does all translations directly.** No API keys needed.

### Step 1: Read all en-US source files

Read these from `fastlane/metadata/en-US/`:
- `name.txt` — app name (max 30 chars)
- `subtitle.txt` — (max 30 chars)
- `description.txt` — (max 4000 chars)
- `keywords.txt` — comma-separated (max 100 chars total)
- `promotional_text.txt` — (max 170 chars)
- `release_notes.txt` — (max 4000 chars)

Also read subscription metadata if it exists:
- `subscription_groups/*/display_name.txt`
- `subscription_groups/*/*/display_name.txt` — (max 30 chars)
- `subscription_groups/*/*/description.txt` — (max 45 chars)

### Step 2: Translate to all languages

Use parallel Agent calls for speed — one agent per language.

Default target languages (check existing locale dirs for project-specific list):
`es-ES`, `de-DE`, `fr-FR`, `it`, `ja`, `ko`, `nl-NL`, `pl`, `pt-BR`, `ro`, `ru`, `th`, `tr`, `uk`, `vi`

**Translation rules:**
- `name.txt`: Keep the app brand name. Max 30 characters. If English name is short enough, keep as-is.
- `subtitle.txt`: MUST be under 30 characters.
- `keywords.txt`: Comma-separated, MUST be under 100 characters. Don't translate brand terms.
- `promotional_text.txt`: MUST be under 170 characters.
- `description.txt`: Max 4000 characters. Keep formatting, URLs, and brand names unchanged. The subscription/legal section at the bottom is easiest to condense if over limit.
- `release_notes.txt`: Keep concise.
- Subscription `display_name.txt`: Max 30 characters.
- Subscription `description.txt`: Max 45 characters.

### Step 3: Validate character limits BEFORE writing

**CRITICAL.** Run this after generating translations. Fix any violations before writing/uploading.

```bash
echo "=== name.txt > 30 ===" && for f in fastlane/metadata/*/name.txt; do l=$(basename $(dirname "$f")); c=$(wc -m < "$f" | tr -d ' '); [ "$c" -gt 30 ] && echo "$l: $c"; done && \
echo "=== subtitle.txt > 30 ===" && for f in fastlane/metadata/*/subtitle.txt; do l=$(basename $(dirname "$f")); c=$(wc -m < "$f" | tr -d ' '); [ "$c" -gt 30 ] && echo "$l: $c"; done && \
echo "=== keywords.txt > 100 ===" && for f in fastlane/metadata/*/keywords.txt; do l=$(basename $(dirname "$f")); c=$(wc -m < "$f" | tr -d ' '); [ "$c" -gt 100 ] && echo "$l: $c"; done && \
echo "=== promotional_text.txt > 170 ===" && for f in fastlane/metadata/*/promotional_text.txt; do l=$(basename $(dirname "$f")); c=$(wc -m < "$f" | tr -d ' '); [ "$c" -gt 170 ] && echo "$l: $c"; done && \
echo "=== description.txt > 4000 ===" && for f in fastlane/metadata/*/description.txt; do l=$(basename $(dirname "$f")); c=$(wc -m < "$f" | tr -d ' '); [ "$c" -gt 4000 ] && echo "$l: $c"; done && \
echo "=== Done ==="
```

**How to fix violations:**
| Field | Strategy |
|-------|----------|
| `name.txt` | Keep brand name, drop "Tracker", "App", use abbreviations |
| `subtitle.txt` | Rewrite shorter |
| `keywords.txt` | Remove trailing keywords one at a time |
| `promotional_text.txt` | Remove filler words, tighten phrasing |
| `description.txt` | Condense subscription/legal section into one paragraph |

### Step 4: Write translated files

Write each translation to `fastlane/metadata/{locale}/{file}`.

### Step 5: Upload

```bash
node scripts/asc-metadata.mjs upload      # all metadata via Fastlane deliver
node scripts/asc-metadata.mjs upload-subs # subscription metadata via ASC API
```

## Re-translation

When re-translating specific files (e.g., "translate the release notes"):
1. Read the en-US source
2. Translate to all languages (parallel agents)
3. Validate character limits
4. Write files (overwrite existing)
5. Upload when asked

## Script Commands

```bash
node scripts/asc-metadata.mjs setup               # Download metadata from ASC
node scripts/asc-metadata.mjs upload               # Upload all metadata via Fastlane deliver
node scripts/asc-metadata.mjs upload-subs          # Upload subscription metadata via ASC API
node scripts/asc-metadata.mjs organize-screenshots # Organize screenshots from Translated/
node scripts/asc-metadata.mjs upload-screenshots   # Upload screenshots via ASC API (--overwrite)
```

## Character Limits

| Field | Max |
|-------|-----|
| `name.txt` | 30 |
| `subtitle.txt` | 30 |
| `keywords.txt` | 100 |
| `promotional_text.txt` | 170 |
| `description.txt` | 4000 |
| `release_notes.txt` | 4000 |
| Subscription `display_name.txt` | 30 |
| Subscription `description.txt` | 45 |

## Directory Structure (in the user's project after setup)

```
.asc-config.json               # ASC API credentials (gitignored)
Gemfile                        # Ruby deps (fastlane)
scripts/
  asc-metadata.mjs             # CLI tool
fastlane/
  Fastfile                     # Fastlane upload lane
  metadata/
    en-US/
      name.txt
      subtitle.txt
      description.txt
      keywords.txt
      promotional_text.txt
      release_notes.txt
      subscription_groups/
        GroupName/
          display_name.txt
          ProductId/
            display_name.txt
            description.txt
    es-ES/
      ...
  screenshots/
    en-US/
      iphone67/
        1.png
  Translated/
    01 - AppName(de).jpg
```

## Troubleshooting

| Error | Fix |
|-------|-----|
| Character limit exceeded on upload | Run validation (Step 3), fix violations, re-upload |
| `Cannot edit when in ACTIVE state` | Non-fatal. Need a new version in PREPARE_FOR_SUBMISSION |
| `bundle exec fastlane not found` | Run `bundle install`. Use `eval "$(mise activate bash)"` if using mise |
| `Config file not found` | Create `.asc-config.json` in project root |
| `App not found` | Check `bundleId` in `.asc-config.json` |
| Precheck warnings (copyright, URLs) | Non-blocking |
