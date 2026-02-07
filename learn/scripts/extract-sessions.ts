#!/usr/bin/env bun
/**
 * extract-sessions.ts
 *
 * Preprocesses Claude Code session history into chunked markdown files
 * suitable for mining by subagents.
 *
 * Usage (invoked automatically by ~/.claude/commands/learn.md):
 *   bun run ~/.claude/learn/scripts/extract-sessions.ts
 *   bun run ~/.claude/learn/scripts/extract-sessions.ts --full
 */

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { homedir } from "node:os";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SessionEntry {
	type: string;
	message?: {
		role?: string;
		content?: string | ContentBlock[];
	};
	timestamp?: string;
	gitBranch?: string;
	sessionId?: string;
}

interface ContentBlock {
	type: string;
	text?: string;
}

interface ExtractedMessage {
	role: "user" | "assistant";
	text: string;
	timestamp: string;
}

interface Session {
	id: string;
	branch: string;
	date: string;
	messages: ExtractedMessage[];
}

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const MAX_MESSAGE_LENGTH = 800;
const MIN_MESSAGES_PER_SESSION = 3; // minimum user+assistant pairs
const MAX_CHUNKS = 3;
const TARGET_CHUNK_SIZE = 50 * 1024; // 50KB

const fullMode = process.argv.includes("--full");
const cwd = process.cwd();
const projectKey = cwd.replaceAll("/", "-");
const historyDir = join(homedir(), ".claude", "projects", projectKey);
const outputDir = join(cwd, ".learn");
const sessionsDir = join(outputDir, "sessions");
const lastRunFile = join(outputDir, ".last-run");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function extractTextFromContent(
	content: string | ContentBlock[] | undefined,
	role: string,
): string {
	if (!content) return "";

	if (typeof content === "string") {
		return content.slice(0, MAX_MESSAGE_LENGTH);
	}

	if (Array.isArray(content)) {
		const textParts: string[] = [];
		for (const block of content) {
			if (block.type === "text" && block.text) {
				textParts.push(block.text);
			}
		}
		const joined = textParts.join("\n");
		return joined.slice(0, MAX_MESSAGE_LENGTH);
	}

	return "";
}

function formatSession(session: Session): string {
	const lines: string[] = [];
	lines.push(
		`## Session: ${session.id} | Branch: ${session.branch} | Date: ${session.date}`,
	);
	lines.push("");

	for (const msg of session.messages) {
		const label = msg.role === "user" ? "**User**" : "**Claude**";
		lines.push(`${label}: ${msg.text}`);
		lines.push("");
	}

	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

// 1. Validate history directory
if (!existsSync(historyDir)) {
	console.error(
		"No Claude Code session history found for this project.",
	);
	console.error(`Expected: ${historyDir}`);
	process.exit(1);
}

// 2. Determine incremental threshold
let threshold = new Date(0); // epoch = process everything
if (!fullMode && existsSync(lastRunFile)) {
	const lastRunStr = await Bun.file(lastRunFile).text();
	const parsed = new Date(lastRunStr.trim());
	if (!Number.isNaN(parsed.getTime())) {
		threshold = parsed;
	}
}

// 3. Discover JSONL files (exclude subagents/)
const allFiles = readdirSync(historyDir).filter((f) => f.endsWith(".jsonl"));
const jsonlFiles: { path: string; mtime: Date }[] = [];

for (const f of allFiles) {
	const fullPath = join(historyDir, f);
	const stat = statSync(fullPath);
	if (stat.mtime > threshold) {
		jsonlFiles.push({ path: fullPath, mtime: stat.mtime });
	}
}

if (jsonlFiles.length === 0) {
	console.log("No new sessions since last run.");
	process.exit(0);
}

// 4. Parse sessions
const sessions: Session[] = [];
let totalMessages = 0;
let skippedFiles = 0;

for (const { path: filePath } of jsonlFiles) {
	const sessionId = basename(filePath, ".jsonl");
	let branch = "unknown";
	let firstTimestamp = "";
	const messages: ExtractedMessage[] = [];

	try {
		const content = await Bun.file(filePath).text();
		const lines = content.split("\n");

		for (const line of lines) {
			if (!line.trim()) continue;

			let entry: SessionEntry;
			try {
				entry = JSON.parse(line);
			} catch {
				continue; // skip malformed lines
			}

			// Capture branch from first entry that has it
			if (entry.gitBranch && branch === "unknown") {
				branch = entry.gitBranch;
			}

			// Capture earliest timestamp
			if (entry.timestamp && !firstTimestamp) {
				firstTimestamp = entry.timestamp;
			}

			// Extract user messages
			if (entry.type === "user" && entry.message) {
				const text = extractTextFromContent(
					entry.message.content,
					"user",
				);
				if (text.trim()) {
					messages.push({
						role: "user",
						text: text.trim(),
						timestamp: entry.timestamp || "",
					});
				}
			}

			// Extract assistant text-only blocks
			if (entry.type === "assistant" && entry.message) {
				const text = extractTextFromContent(
					entry.message.content,
					"assistant",
				);
				if (text.trim()) {
					messages.push({
						role: "assistant",
						text: text.trim(),
						timestamp: entry.timestamp || "",
					});
				}
			}
		}
	} catch {
		skippedFiles++;
		continue;
	}

	// Count user+assistant message pairs
	const userCount = messages.filter((m) => m.role === "user").length;
	const assistantCount = messages.filter((m) => m.role === "assistant").length;
	const pairCount = Math.min(userCount, assistantCount);

	if (pairCount < MIN_MESSAGES_PER_SESSION) {
		continue; // likely abandoned session
	}

	const date = firstTimestamp
		? firstTimestamp.slice(0, 10) // YYYY-MM-DD
		: "unknown";

	sessions.push({ id: sessionId, branch, date, messages });
	totalMessages += messages.length;
}

if (sessions.length === 0) {
	console.log(
		"No sessions with enough content found (all had fewer than 3 message pairs).",
	);
	process.exit(0);
}

// 5. Sort sessions by date (newest first)
sessions.sort((a, b) => b.date.localeCompare(a.date));

// 6. Build chunks
const formattedSessions = sessions.map((s) => ({
	text: formatSession(s),
	session: s,
}));

const totalSize = formattedSessions.reduce((acc, s) => acc + s.text.length, 0);

// Determine actual chunk size to stay within MAX_CHUNKS
const actualChunkSize =
	totalSize <= TARGET_CHUNK_SIZE
		? totalSize + 1 // single chunk
		: Math.max(TARGET_CHUNK_SIZE, Math.ceil(totalSize / MAX_CHUNKS));

const chunks: string[][] = [[]];
let currentChunkSize = 0;

for (const { text } of formattedSessions) {
	if (
		currentChunkSize + text.length > actualChunkSize &&
		chunks.length < MAX_CHUNKS &&
		chunks[chunks.length - 1].length > 0
	) {
		chunks.push([]);
		currentChunkSize = 0;
	}
	chunks[chunks.length - 1].push(text);
	currentChunkSize += text.length;
}

// 7. Write output
mkdirSync(sessionsDir, { recursive: true });

// Clean previous chunks
const existingChunks = existsSync(sessionsDir)
	? readdirSync(sessionsDir).filter((f) => f.startsWith("chunk-"))
	: [];
for (const f of existingChunks) {
	const p = join(sessionsDir, f);
	try {
		Bun.write(p, ""); // clear contents so we don't have stale data
	} catch {
		// ignore
	}
}

for (let i = 0; i < chunks.length; i++) {
	const chunkContent = `# Session History — Chunk ${i + 1} of ${chunks.length}\n\n${chunks[i].join("\n---\n\n")}`;
	const chunkPath = join(sessionsDir, `chunk-${i + 1}.md`);
	writeFileSync(chunkPath, chunkContent, "utf-8");
}

// Write last-run timestamp
writeFileSync(lastRunFile, new Date().toISOString(), "utf-8");

// 8. Report
const newLabel = fullMode ? "" : " new";
console.log(
	`✓ Processed ${sessions.length} sessions (${jsonlFiles.length}${newLabel} files), ${totalMessages} messages, ${chunks.length} chunk${chunks.length > 1 ? "s" : ""}`,
);
if (skippedFiles > 0) {
	console.log(`  (${skippedFiles} file${skippedFiles > 1 ? "s" : ""} skipped due to errors)`);
}
