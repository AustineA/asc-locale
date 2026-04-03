#!/usr/bin/env node

import { existsSync, mkdirSync, cpSync, symlinkSync, readlinkSync, unlinkSync, readdirSync, rmSync } from "fs";
import { join, resolve } from "path";
import { homedir } from "os";
import { fileURLToPath } from "url";

const HOME = homedir();
const SKILL_NAME = "asc-locale";
const INSTALL_DIR = join(HOME, ".agents", "skills", SKILL_NAME);

// Resolve the skill/ directory relative to this script
const __dirname = resolve(fileURLToPath(import.meta.url), "..");
const SKILL_SOURCE = resolve(__dirname, "..", "skill");

// Agent directories that support skills
const AGENTS = [
  { name: "Claude Code", dir: join(HOME, ".claude", "skills") },
  { name: "Cursor", dir: join(HOME, ".cursor", "skills") },
  { name: "Windsurf", dir: join(HOME, ".windsurf", "skills") },
  { name: "Antigravity", dir: join(HOME, ".antigravity", "skills") },
  { name: "Trae", dir: join(HOME, ".trae", "skills") },
  { name: "Amp", dir: join(HOME, ".amp", "skills") },
];

const args = process.argv.slice(2);
const command = args[0] || "install";

function log(msg) { console.log(`  ${msg}`); }
function success(msg) { console.log(`  ✅ ${msg}`); }
function skip(msg) { console.log(`  ⏭️  ${msg}`); }
function warn(msg) { console.log(`  ⚠️  ${msg}`); }

// ─── INSTALL ───

function install() {
  console.log(`\n📦 Installing ${SKILL_NAME}...\n`);

  // Step 1: Copy skill to ~/.agents/skills/asc-locale
  if (existsSync(INSTALL_DIR)) {
    log(`Updating ${INSTALL_DIR}`);
    cpSync(SKILL_SOURCE, INSTALL_DIR, { recursive: true, force: true });
  } else {
    log(`Creating ${INSTALL_DIR}`);
    mkdirSync(INSTALL_DIR, { recursive: true });
    cpSync(SKILL_SOURCE, INSTALL_DIR, { recursive: true });
  }
  success(`Skill installed to ~/.agents/skills/${SKILL_NAME}`);

  // Step 2: Create symlinks in agent directories
  console.log(`\n🔗 Linking to agents...\n`);

  let linked = 0;

  for (const agent of AGENTS) {
    // Only link to agents that exist on this system
    const agentRoot = resolve(agent.dir, "..");
    if (!existsSync(agentRoot)) {
      skip(`${agent.name} not found`);
      continue;
    }

    // Create skills dir if it doesn't exist
    if (!existsSync(agent.dir)) {
      mkdirSync(agent.dir, { recursive: true });
    }

    const linkPath = join(agent.dir, SKILL_NAME);

    // Remove existing symlink/dir if present
    if (existsSync(linkPath)) {
      try {
        const target = readlinkSync(linkPath);
        if (target === INSTALL_DIR) {
          skip(`${agent.name} already linked`);
          linked++;
          continue;
        }
        unlinkSync(linkPath);
      } catch {
        // Not a symlink, it's a real directory — warn but don't delete
        warn(`${agent.name}: ${linkPath} exists and is not a symlink. Skipping.`);
        continue;
      }
    }

    try {
      symlinkSync(INSTALL_DIR, linkPath);
      success(`${agent.name} → ~/.agents/skills/${SKILL_NAME}`);
      linked++;
    } catch (e) {
      warn(`${agent.name}: ${e.message}`);
    }
  }

  console.log(`\n🎉 Done! Linked to ${linked} agent(s).\n`);
  console.log(`Next steps:`);
  console.log(`  1. Open your iOS project in Claude Code (or any linked agent)`);
  console.log(`  2. Say: "Set up app store metadata for this project"`);
  console.log(`  3. Claude handles the rest\n`);
}

// ─── UNINSTALL ───

function uninstall() {
  console.log(`\n🗑️  Uninstalling ${SKILL_NAME}...\n`);

  // Remove symlinks
  for (const agent of AGENTS) {
    const linkPath = join(agent.dir, SKILL_NAME);
    if (existsSync(linkPath)) {
      try {
        readlinkSync(linkPath); // verify it's a symlink
        unlinkSync(linkPath);
        success(`Removed ${agent.name} link`);
      } catch {
        skip(`${agent.name} is not a symlink, leaving it`);
      }
    }
  }

  // Remove the skill
  if (existsSync(INSTALL_DIR)) {
    rmSync(INSTALL_DIR, { recursive: true, force: true });
    success(`Removed ~/.agents/skills/${SKILL_NAME}`);
  }

  console.log(`\n✅ Uninstalled.\n`);
}

// ─── STATUS ───

function status() {
  console.log(`\n📊 ${SKILL_NAME} status\n`);

  if (existsSync(INSTALL_DIR)) {
    success(`Installed at ~/.agents/skills/${SKILL_NAME}`);
    const files = readdirSync(INSTALL_DIR);
    log(`Files: ${files.join(", ")}`);
  } else {
    warn(`Not installed`);
  }

  console.log();
  for (const agent of AGENTS) {
    const linkPath = join(agent.dir, SKILL_NAME);
    if (existsSync(linkPath)) {
      try {
        const target = readlinkSync(linkPath);
        success(`${agent.name} → ${target}`);
      } catch {
        log(`${agent.name}: exists (not a symlink)`);
      }
    } else {
      const agentRoot = resolve(agent.dir, "..");
      if (existsSync(agentRoot)) {
        skip(`${agent.name}: not linked`);
      }
    }
  }
  console.log();
}

// ─── CLI ───

const commands = { install, uninstall, status };

if (!commands[command]) {
  console.log(`
${SKILL_NAME} — App Store metadata skill installer

Usage: npx ${SKILL_NAME} <command>

Commands:
  install      Install skill and link to all agents (default)
  uninstall    Remove skill and all agent links
  status       Show installation status
`);
  process.exit(0);
}

commands[command]();
