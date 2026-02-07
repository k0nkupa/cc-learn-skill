# cc-learn-skill

A [Claude Code](https://docs.anthropic.com/en/docs/claude-code) command that mines your session history to extract project knowledge and recommend new skills. It runs a multi-stage pipeline using parallel agents to analyze your past conversations and surface patterns, decisions, mistakes, and opportunities for automation.

## What It Does

When you run `/learn`, the pipeline:

1. **Preprocesses** your Claude Code session history into digestible chunks
2. **Mines** each chunk in parallel, extracting knowledge across 10 categories
3. **Synthesizes** all miner outputs into a unified, deduplicated knowledge base
4. **Recommends** new skills/agents/commands based on gaps in your current setup
5. **Reports** a summary of findings

Output is written to `.learn/` in your project directory:

```
.learn/
├── sessions/          # Preprocessed session chunks
│   ├── chunk-1.md
│   ├── chunk-2.md
│   └── chunk-3.md
├── raw/               # Individual miner outputs
│   ├── miner-1.md
│   ├── miner-2.md
│   └── miner-3.md
├── KNOWLEDGE.md       # Unified knowledge base
├── RECOMMENDATIONS.md # Skill gap analysis and proposals
└── .last-run          # Timestamp for incremental processing
```

## Knowledge Categories

The mining stage extracts knowledge across these 10 categories:

| Category | What It Captures |
|----------|-----------------|
| Architectural Decisions | Technology choices, pattern adoption, design trade-offs |
| Recurring Code Patterns | Import patterns, component structures, data fetching |
| Anti-Patterns & Mistakes | Failed approaches, bugs, root causes, and resolutions |
| Domain Knowledge | Business terms, entity relationships, validation rules |
| Tool & Library Preferences | CLI commands, preferred libraries, build configs |
| Coding Style Preferences | Naming conventions, formatting, TypeScript strictness |
| Workflow Habits | Plan-first vs code-first, testing patterns, git workflow |
| Pain Points | Recurring frustrations, configuration difficulties |
| Integration Quirks | API gotchas, auth edge cases, data format issues |
| Performance Learnings | Optimization techniques, caching strategies, bottlenecks |

## Prerequisites

- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI installed
- [Bun](https://bun.sh) runtime (used to run the preprocessing script)

## Installation

### Quick Install

Copy the files into your Claude Code configuration directories:

```bash
# Clone the repo
git clone https://github.com/k0nkupa/cc-learn-skill.git
cd cc-learn-skill

# Copy command
cp commands/learn.md ~/.claude/commands/learn.md

# Copy agents
cp agents/learn-miner.md ~/.claude/agents/learn-miner.md
cp agents/learn-synthesizer.md ~/.claude/agents/learn-synthesizer.md
cp agents/learn-recommender.md ~/.claude/agents/learn-recommender.md

# Copy preprocessing script
mkdir -p ~/.claude/learn/scripts
cp learn/scripts/extract-sessions.ts ~/.claude/learn/scripts/extract-sessions.ts
```

### Verify Installation

```bash
ls ~/.claude/commands/learn.md
ls ~/.claude/agents/learn-{miner,synthesizer,recommender}.md
ls ~/.claude/learn/scripts/extract-sessions.ts
```

## Usage

Inside any project with Claude Code session history:

```
/learn          # Incremental - only processes new sessions since last run
/learn --full   # Full reprocess - re-analyzes all sessions from scratch
```

The command will print progress as it works through each stage. Typical runtime is 2-5 minutes depending on session history size.

### Reading the Output

**`.learn/KNOWLEDGE.md`** contains your unified knowledge base organized by category. Each finding includes:

- Confidence level (HIGH / MEDIUM / LOW) based on how many sessions and miners confirmed it
- Session ID references for traceability
- Cross-references between related findings

**`.learn/RECOMMENDATIONS.md`** contains:

- An inventory of your existing skills, agents, commands, and MCP servers
- Prioritized proposals for new skills based on knowledge gaps
- Enhancement suggestions for existing skills
- A "NOT recommended" section showing what was considered but rejected

## Architecture

```
~/.claude/
├── commands/
│   └── learn.md              # Command orchestrator (entry point)
├── agents/
│   ├── learn-miner.md        # Self-contained mining agent
│   ├── learn-synthesizer.md  # Self-contained synthesis agent
│   └── learn-recommender.md  # Self-contained recommender agent
└── learn/
    └── scripts/
        └── extract-sessions.ts  # Session history preprocessor
```

### Pipeline Flow

```
/learn
  │
  ├─ Phase 1: Announce (print overview)
  │
  ├─ Phase 2: Preprocess
  │    └─ bun run extract-sessions.ts
  │         └─ Reads ~/.claude/projects/<key>/*.jsonl
  │         └─ Writes .learn/sessions/chunk-*.md
  │
  ├─ Phase 3: Mine (parallel)
  │    ├─ learn-miner → chunk-1 → miner-1.md
  │    ├─ learn-miner → chunk-2 → miner-2.md
  │    └─ learn-miner → chunk-3 → miner-3.md
  │
  ├─ Phase 4: Synthesize (sequential)
  │    └─ learn-synthesizer → miner-*.md → KNOWLEDGE.md
  │
  ├─ Phase 5: Recommend (sequential)
  │    └─ learn-recommender → KNOWLEDGE.md → RECOMMENDATIONS.md
  │
  └─ Phase 6: Report (print summary)
```

### Design Decisions

- **Self-contained agents**: Each agent embeds its full instructions rather than referencing external files. This eliminates cross-file dependencies and makes agents work reliably when spawned as subprocesses.
- **Incremental processing**: The preprocessor tracks a `.last-run` timestamp so subsequent runs only process new sessions. Use `--full` to override.
- **Parallel mining**: Chunks are processed by independent miner agents simultaneously, then results flow sequentially through synthesis and recommendation.
- **Confidence scoring**: Findings are scored based on cross-miner agreement and session frequency (HIGH: 2+ miners or 3+ sessions, MEDIUM: 2 sessions or 2 miners, LOW: 1 session/1 miner).
- **Anti-duplication**: The recommender explicitly verifies every proposal against existing capabilities before including it.

### Preprocessing Details

The `extract-sessions.ts` script:

- Reads JSONL session history from `~/.claude/projects/<project-key>/`
- Filters to sessions with 3+ user/assistant message pairs
- Truncates individual messages to 800 characters
- Splits sessions into up to 3 chunks targeting ~50KB each
- Sorts sessions newest-first within chunks

## Customization

### Adjusting Chunk Size

Edit `learn/scripts/extract-sessions.ts`:

```typescript
const MAX_CHUNKS = 3;              // Maximum number of parallel miners
const TARGET_CHUNK_SIZE = 50 * 1024; // Target size per chunk in bytes
const MAX_MESSAGE_LENGTH = 800;     // Truncation limit per message
const MIN_MESSAGES_PER_SESSION = 3; // Minimum message pairs to include
```

### Adding Knowledge Categories

Edit `agents/learn-miner.md` and add new categories to the `<knowledge_categories>` section and the output format template. Update `agents/learn-synthesizer.md` output format to match.

### Changing Capability Scan Locations

Edit the `<capability_scan_locations>` section in `agents/learn-recommender.md` to add or remove directories the recommender checks for existing capabilities.

## Gitignore

Add `.learn/` to your project's `.gitignore` — the output is machine-generated and project-specific:

```
# Claude Code learn output
.learn/
```

## License

MIT
