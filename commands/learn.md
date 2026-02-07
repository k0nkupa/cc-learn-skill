---
name: learn
description: Mine session history to extract project knowledge and recommend new skills
argument-hint: "[--full]"
allowed-tools: [Read, Bash, Glob, Task]
---

# /learn — Session History Mining Pipeline

Run a 5-stage pipeline: preprocess → mine → synthesize → recommend → report.

Pass `--full` to reprocess all sessions (default: incremental since last run).

## Phase 1: Announce

Print this to the user:

```
Starting session history mining pipeline...

Stage 1: Preprocess — Extract messages from session history into chunks
Stage 2: Mine — Parallel agents extract knowledge across 10 categories
Stage 3: Synthesize — Merge and deduplicate findings into unified knowledge base
Stage 4: Recommend — Analyze gaps and suggest new skills
Stage 5: Report — Summarize findings

This may take a few minutes depending on session history size.
```

## Phase 2: Preprocess

Run the preprocessing script:

```bash
bun run ~/.claude/learn/scripts/extract-sessions.ts
```

If the user passed `--full`:

```bash
bun run ~/.claude/learn/scripts/extract-sessions.ts --full
```

**Handle results:**
- Exit code **1** → report the error and **stop**
- Output contains "No new sessions" → report "No new sessions since last run. Use `/learn --full` to reprocess everything." and **stop**
- Otherwise → parse session/chunk counts from output, continue

## Phase 3: Mine

1. Use Glob to find all chunk files: `.learn/sessions/chunk-*.md`
2. Create raw output directory: `mkdir -p .learn/raw`
3. For each chunk file, spawn a `learn-miner` agent **in parallel** (all in a single message with multiple Task calls):

```
For each chunk-{N}.md:
  Task:
    subagent_type: "learn-miner"
    prompt: |
      First, read /Users/tony/.claude/agents/learn-miner.md for your role and instructions.

      <task_context>
      Input: .learn/sessions/chunk-{N}.md
      Output: .learn/raw/miner-{N}.md
      </task_context>
```

Wait for ALL miners to complete. Note any failures but continue with successful ones.

## Phase 4: Synthesize

After all miners finish, spawn a single `learn-synthesizer` agent:

```
Task:
  subagent_type: "learn-synthesizer"
  prompt: |
    First, read /Users/tony/.claude/agents/learn-synthesizer.md for your role and instructions.

    <task_context>
    Input: .learn/raw/miner-*.md (use Glob to discover all)
    Output: .learn/KNOWLEDGE.md
    </task_context>
```

Verify `.learn/KNOWLEDGE.md` was created.

## Phase 5: Recommend

After synthesis completes, spawn a single `learn-recommender` agent:

```
Task:
  subagent_type: "learn-recommender"
  prompt: |
    First, read /Users/tony/.claude/agents/learn-recommender.md for your role and instructions.

    <task_context>
    Input: .learn/KNOWLEDGE.md
    Output: .learn/RECOMMENDATIONS.md
    </task_context>
```

Verify `.learn/RECOMMENDATIONS.md` was created.

## Phase 6: Report

Read KNOWLEDGE.md and RECOMMENDATIONS.md, count findings by scanning section headers and table rows, then print:

```
Learning complete!

Knowledge base: .learn/KNOWLEDGE.md
Recommendations: .learn/RECOMMENDATIONS.md

Key findings:
- {N} architectural decisions documented
- {N} recurring patterns identified
- {N} common mistakes catalogued
- {N} skill recommendations generated

Review the files above for detailed findings.
```
