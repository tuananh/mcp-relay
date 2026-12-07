# Tool Search (Deferred MCP Tool Loading)

**Status:** Implemented, enabled by default (`TASK_TOOL_SEARCH=true`).

This document specifies how task runs avoid sending every enabled MCP tool
definition to the model on every turn. It covers the meta-tool contract, the
search algorithm, runner integration, limits, metrics and failure modes. The
[task specification](api-tasks.md) describes how tool search fits into the run
lifecycle.

## Motivation

An MCP profile is an aggregation point, and its tool catalog is sent to the
model. That payload is much larger than the prompt:

| Profile | Enabled tools | Serialized tool JSON | Approx. input tokens per call |
| --- | ---: | ---: | ---: |
| GitLab + Notion | 126 | 334 KB | ~55,000 |
| GitLab only | 49 | 85 KB | ~14,000 |
| Notion only | 77 | 249 KB | ~42,000 |

With a 4-run sample this produced 812,967 input tokens but only 7,321 output
tokens. The cost is almost entirely static tool descriptions repeated on every
model turn, not the task's content.

Tool search replaces that static prefix with a small, local meta-tool. The
model asks for tools when it needs them, and only the matching definitions are
advertised from that point on. This follows the deferred-catalog approach
described in [Kiro's Tool Search documentation](https://kiro.dev/docs/mcp/tool-search/):
index names and descriptions, advertise a compact interface, load a tool's full
definition only when needed.

Measured result on the same profile after tool search:

| Task | Tokens per run (input + output) | Model calls | Input tokens per call |
| --- | ---: | ---: | ---: |
| GitLab repository listing | ~17,500 | 4 | ~4,000 |
| Notion page listing | ~60,000 | 7 | ~8,300 |

The remaining input is the system prompt, the loaded tool schemas and
conversation history. Prompt-cache hits still count as prompt tokens in the
provider's `usage`, so billed cost is typically lower.

## Design overview

The catalog is still built from the profile's enabled tools, using the same
allow-list filtering as before. The difference is what is advertised to the
provider:

```text
profile tools (126) ──▶ catalog (in memory, per run)
                          │
                          ├── advertised initially: [tool_search]
                          │
model ──▶ tool_search("list gitlab projects")
                          │
                          ├── rank + select tools
                          ├── activate full definitions
                          └── result: names, servers, short descriptions
                          │
model ──▶ gitlab_list_projects(...)   (now advertised)
                          │
                          └── normal MCP executor path (allow-list enforced)
```

Search is a local operation. It never calls an upstream MCP server and never
bypasses the profile's allowed-tool filtering.

## The `tool_search` tool

If the catalog contains a tool named `tool_search`, the local tool is renamed
to `relay_tool_search_1`, `relay_tool_search_2`, … so it can never collide with
an MCP tool.

### Arguments

| Name | Type | Required | Default | Description |
| --- | --- | --- | --- | --- |
| `query` | string | yes | — | Short description of the work or tool needed, for example `list gitlab projects` |
| `limit` | integer | no | 8 | Maximum tools to load, 1–20 |

The tool description tells the model that MCP definitions are not loaded up
front and that matching tools become available on the next turn.

### Result

The result is a JSON string delivered as the tool message:

```json
{
  "query": "list gitlab projects",
  "matches": [
    {
      "name": "gitlab_list_projects",
      "server": "GitLab",
      "description": "List projects the user can access…",
      "loaded": true
    }
  ],
  "note": "Loaded 1 tool(s). Call them directly by name on your next turn."
}
```

- Only names, registry server names and descriptions (truncated to 240
  characters) are returned. Full JSON schemas are **not** included in the
  result; they are advertised as tool definitions on the next turn.
- `loaded` indicates whether this search newly activated the tool.
- `note` explains what happened, including a list of connected servers when
  nothing matched.

## Search algorithm

The catalog is indexed in memory by tool name, description and registry server
name. Search is lexical and deterministic:

1. Lowercase the query and split it on non-alphanumeric characters.
2. Drop a small stop-word set (`the`, `a`, `of`, `my`, `all`, …).
3. Expand a synonym table: `repo`/`repos` → `project`/`repository`, `pr` →
   `merge`/`request`, `page` → `pages`, `issue` → `issues`, and similar.
4. Score each tool:
   - phrase match in the tool name → highest score;
   - each query token in the name → high;
   - token in the registry server name → medium;
   - token in the description → low;
   - phrase match in the description → additional weight.
5. Sort by score, then name for stable ordering, and take up to `limit` tools.

If no tool scores above zero, the result is an empty `matches` array with a
note listing the connected servers. The model can retry with a server name or
different vocabulary until `MAX_TOOL_ROUNDTRIPS` is exhausted.

Search is keyword-based, not semantic. A query with no lexical overlap with a
tool's name, description or server will not find it; future work includes
embeddings or a generated tool summary.

## Activation and advertisement

- The first request advertises only the local search tool. If the profile has
  no tools, no search tool is advertised and behaviour is unchanged.
- A search activates up to `limit` full tool definitions. They are advertised
  alongside `tool_search` on the next and all subsequent turns of that run.
- At most **24** tools stay active. Adding more evicts the oldest activated
  tool (FIFO); the search tool is never evicted. If a model later calls a
  catalog tool that is no longer active, the runner reactivates it and executes
  it.
- Active tools are per run and in memory. On resume, the runner rebuilds the
  catalog and starts with only the search tool; conversation history may still
  contain loaded tool names, which is why the runner also activates any known
  catalog tool named in a tool call before executing it.

## Runner integration

In the task runner:

1. Build the catalog with `Executor.ListTools` (unchanged, still filtered by the
   profile allow-list).
2. If `TASK_TOOL_SEARCH` is enabled and the catalog is non-empty, create the
   per-run search state.
3. Append the tool-search instructions to the checkpoint system prompt once.
   The instructions name the search tool, explain that it must be used before
   claiming a capability is unavailable, and list connected servers.
4. Advertise `search.Current()` on every model turn instead of the full
   catalog.
5. Intercept `tool_search` calls in the tool-execution loop:
   - parse `query` and `limit`;
   - rank and activate matches;
   - persist a normal `tool_call` / `tool_response` inference turn;
   - return the JSON result without invoking the MCP executor.
6. Execute all other tool calls through the existing executor path. A known
   but inactive catalog tool is activated first.

Tool searches are counted in `runs.tool_calls_count` and appear in inference
turns like any other tool call. They are never written to the upstream tool-call
audit path because no upstream tool is called.

## Configuration

| Variable | Default | Effect |
| --- | --- | --- |
| `TASK_TOOL_SEARCH` | `true` | `false` advertises the full catalog on every turn (pre-tool-search behaviour) |

Fixed limits:

| Limit | Value |
| --- | ---: |
| Default tools loaded per search | 8 |
| Maximum tools loaded per search (`limit`) | 20 |
| Maximum active tools per run | 24 |

`MAX_TOOL_ROUNDTRIPS` still counts a search round. A run needs at least one
round for the search, one for the tool call and one for the final answer, so
increase it when tasks perform many sequential searches.

## Metrics

| Metric | Type | Description |
| --- | --- | --- |
| `mcp_relay.task.tool_search` | Counter | Searches, with `mcp_relay.outcome` = `success` or `no_match` |
| `mcp_relay.task.tool_search.loaded` | Histogram | Number of tools newly loaded by one search |

The Grafana dashboard includes **Tool searches / min** and **Tools loaded per
search (p50/p95)**. Token metrics (`gen_ai.client.token.usage`) show the
resulting reduction; see [metrics.md](metrics.md).

## Security and correctness

- The catalog is already restricted to the profile's active installations and
  allowed tools. Search cannot load anything the profile could not have
  advertised.
- The model's search query is untrusted input used only for local ranking. It is
  not executed, forwarded upstream or written to audit logs.
- Search results expose only tool names, server names and descriptions, which
  the model would have received as definitions under the previous behaviour.
- Description text is truncated in search results to bound the result size.
- Tool calls still go through the normal executor, which re-checks the
  profile's enabled-tool set; activation is an advertisement concern, not an
  authorization bypass.

## Failure modes

| Situation | Behaviour |
| --- | --- |
| Query matches nothing | Empty `matches`, note lists connected servers; search counted as `no_match` |
| Empty query | Result says the query is required; no tools activated |
| Search name collides with an MCP tool | Local tool renamed `relay_tool_search_N` |
| Active cap exceeded | Oldest non-search tool evicted; reactivated if called again |
| Run resumes from checkpoint | Catalog rebuilt, only search advertised, known tool calls activate on demand |
| Tool search disabled | Full catalog advertised every turn; no search metrics |
| `MAX_TOOL_ROUNDTRIPS` exhausted during searching | Final tool-less follow-up generation, as before |

## Testing

- Unit tests cover ranking, no-match server hints, the active-tool cap and tool
  name collisions (`internal/tasks/toolsearch_test.go`).
- An integration test drives a fake provider through
  `tool_search` → loaded tool → final answer and asserts the advertised tools,
  executor calls, inference turns and counters
  (`internal/tasks/runner_integration_test.go`).
- The Prometheus exporter contract test asserts the two tool-search metric
  names (`internal/telemetry/telemetry_test.go`).

## Future work

- Semantic/embedding search or an LLM-generated catalog summary for queries
  that do not share words with a tool.
- Token-aware activation limits instead of a fixed count of 24.
- A `tool_load` meta-tool that loads exact tool IDs, matching the newer Kiro
  path where the model sees a compact catalog.
- Per-task tool scoping (choose installations on the task) as a complement to
  search.
- Persisting per-run token usage for exact per-task cost reporting.
