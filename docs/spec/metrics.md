# Metrics Specification

**Status:** Implemented (v1). The metric names and attributes below are the
public surface operators build dashboards and alerts on, so they change only
with a documented migration. Tracing is a separate design. Implementation
notes and known gaps are in [§13](#13-implementation-notes-v1).

## 1. Goals

MCP Relay is self-hosted, and its operators need to answer two different kinds
of question without adding a control plane:

1. **Is the service healthy?** Latency, error rate, saturation, upstream
   failures, database pressure, runtime pressure.
2. **What is the service doing?** Which MCP servers and tools are used, how
   often, by which surface, with what success rate; how many profiles, users,
   installations and API keys exist; how task runs and LLM calls behave.

Success criteria:

- A single scrape endpoint (or OTLP push) with no agent required, defaulting to
  a loopback admin listener.
- A useful overview dashboard built only from these metrics.
- Every business counter can be answered as "how many times per server / tool /
  surface", and every failure can be split by a low-cardinality reason.
- No per-user, per-profile, per-request or per-URL label, and no prompt or tool
  argument content in metrics.

## 2. Non-goals

- **Per-user / per-profile analytics.** "Who called this tool, and when" is an
  audit question. `audit_logs` already records `tool_call_executed` with
  `profile_id`, `profile_name`, `server_name`, `tool_name` and
  `execution_successful`. Two caveats before building an admin analytics view:
  `tool_name` is installation-prefixed (the raw upstream name has to be
  stripped), `server_name` is only present when the client sends it, and calls
  rejected before execution are not audited at all. Add the resolved registry
  server and denied calls to the audit event if per-profile analytics is
  required; do not turn any of it into metric labels.
- **Billing and cost estimates.** Token counts are exported; prices change too
  often to encode in the binary.
- **Tracing.** Separate design. Trace *exemplars* on latency histograms are a
  follow-up once traces exist.
- **SLO evaluation and alert routing.** Consumers (Prometheus rules, Grafana
  alerts) own that.

## 3. Two metric families

| Family | Question | Naming | Source |
| --- | --- | --- | --- |
| **Platform** (system) | Is the process healthy and fast? | OpenTelemetry semantic conventions (`http.*`, `db.*`, `process.*`) | Instrumentation libraries and Go runtime |
| **Product** (business) | What is being used, how much, and how well? | `mcp_relay.*`, plus MCP and GenAI semantic conventions at protocol boundaries | Hand-written instruments in the API |

The split is for ownership, not for export: both families go to the same
exporter and the same scrape endpoint.

At the MCP boundary we do **not** invent names where an OpenTelemetry
convention already exists. The MCP conventions are still
`Development`, so we pin the version we implement against and treat a rename as
a breaking change. See
[Semantic conventions for MCP](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/mcp.md)
and the corresponding [Go `mcpconv` package](https://pkg.go.dev/go.opentelemetry.io/otel/semconv/v1.41.0/mcpconv).

### Naming rules

- Custom instruments use the `mcp_relay.` prefix, dots in the OTel name. The
  Prometheus exporter rewrites dots to underscores, appends unit suffixes and
  `_total` for counters: `mcp_relay.mcp.tool.calls` becomes
  `mcp_relay_mcp_tool_calls_total`.
- Latency histograms use the `s` unit and seconds; sizes use `By`; counts use
  annotations such as `{call}`, `{server}`, `{run}`.
- Attribute keys are dotted lowercase, following OTel: `mcp_relay.server.name`.
  We never reuse `mcp.*` for our own attributes; that namespace belongs to the
  MCP conventions.
- Histograms follow the bucket advice of the convention they belong to. Tool
  and HTTP latency get `[0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5,
  10, 30, 60, 120, 300]`; the MCP convention prescribes the same set starting at
  `0.01`, and we prepend `0.005` because in-process JSON-RPC calls are fast.

## 4. Cardinality contract

This is the part of the design most likely to go wrong in production.

### Allowed labels

| Attribute | Values | Bounded by |
| --- | --- | --- |
| `mcp_relay.server.name` | Registry `mcp_servers.name`, not the per-profile installation alias | Number of registered servers (cap 500, then `_other`) |
| `mcp_relay.tool.name` | Upstream tool name, without the installation prefix | Distinct tools seen (cap 2,000 globally, then `_other`) |
| `mcp_relay.surface` | `profile_jsonrpc`, `profile_streamable`, `profile_sse`, `server_sse`, `task`, `admin_test` | Closed set |
| `mcp_relay.outcome` | `success`, `error`, `denied` | Closed set |
| `mcp_relay.principal.type` | `session`, `api_key`, `oauth_token`, `webhook` | Closed set |
| `mcp_relay.auth.type` | `none`, `oauth`, `apikey` | Closed set (mirrors the registry) |
| `mcp_relay.output.action` | `log`, `structured`, `email`, `webhook`, `task` | Closed set |
| `mcp_relay.dependency` | `upstream_mcp`, `oidc`, `oauth`, `llm`, `s3`, `ses`, `email`, `webhook` | Closed set |
| `error.type` | Low-cardinality class: `timeout`, `connection_refused`, `upstream_5xx`, `auth_failed`, `rate_limited`, `invalid_request`, `_OTHER` | Closed set |
| `http.route` | chi route pattern, never the raw path | Route table |
| `server.address` | Upstream hostname (no scheme, no path) | Configured dependencies |
| `reason` | `not_in_profile`, `unknown_tool`, `unknown_server`, `expired`, `bad_signature`, `invalid_api_token`, `unknown_user`, `unknown_task`, `missing` | Closed set |
| `run.status`, `server.status`, `installation.status`, `profile.visibility`, `state` | Lifecycle enums that mirror the schema | Closed sets |
| `gen_ai.*` | `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.token.type` | Models/providers are configured |

### Forbidden labels

`user.id`, `user.email`, `profile.id`, `profile.name`, `installation.name`,
`api_key.id`, `oauth.client.id`, `session.id`, `jsonrpc.request.id`, IP
addresses, endpoint URLs, SQL text, JSON-RPC method params, prompt or tool
argument content, HTTP `User-Agent`.

Anything that identifies a tenant or a person belongs in logs or audit events,
not in metric dimensions.

### Enforcement

- A small `labelGuard` in the telemetry package caches known values for the two
  open-ended dimensions (`server`, `tool`). Past the cap it emits `_other` and
  increments `mcp_relay.metrics.labels.saturated` so the cap is visible instead
  of silently truncating.
- `METRICS_TOOL_LABELS=false` collapses `mcp_relay.tool.name` out of all
  instruments. Recommended for large multi-tenant deployments.
- A unit test asserts that every instrument created by the telemetry package is
  in a checked-in allow-list of names, so adding a metric requires updating the
  contract.

## 5. Instrumentation points

This maps the design onto the existing code paths; it is the implementation
checklist.

| Code path | What is measured |
| --- | --- |
| `internal/app/app.go` middleware chain | Inbound HTTP duration, size, in-flight requests; panics |
| `internal/database` (`pgxpool`) | DB operation duration, pool saturation |
| `internal/ai`, `internal/oauth*`, `internal/storage`, `internal/email`, task webhook delivery | Outbound HTTP by dependency |
| `internal/handlers/mcpprofiles` (`jsonrpc`, `streamGET`, `streamPOST`, `messages`) | Inbound MCP operation and session duration, tool-call count/outcome by surface |
| `internal/handlers/mcpsse` | Direct server SSE session lifetime |
| `internal/profilemcp` (`Session.CallTool`, `ListTools`, `Executor`) | Business attribution: registry server, upstream tool, denial reason |
| `internal/mcpclient` (`Client`, `Proxy`) | Outbound MCP operation duration per upstream |
| `internal/handlers/mcptools` (`test`, `tools`, `tools/refresh`) | `admin_test` surface calls and tool discovery |
| `internal/tasks/runner.go` | Run lifecycle, duration, tool-call and inference-turn distributions |
| `internal/ai` | GenAI request duration and token usage |
| `internal/handlers/webhooks` | Signed-URL invocations and rejection reasons |
| `internal/oauthserver` / `profilemcp` token refresh | Outbound OAuth refresh outcomes |
| Background collector (new) | Registry/inventory gauges, cached from Postgres |

An important attribution detail: `mcpclient.Proxy` addresses upstreams by
**installation alias** (`profile_servers.name`) because tool names are prefixed
with it. The registry server (`mcp_servers.name`) is what operators think in.
`ServerConfig` therefore gains a `ServerName` field used only for telemetry;
`Name` keeps its current prefixing behaviour.

## 6. Platform metrics

### 6.1 Runtime and process

Emitted by `go.opentelemetry.io/contrib/instrumentation/runtime` (Go semantic
conventions), plus a small custom collector for process CPU, RSS and file
descriptors (no extra agent, no cgo).

| Metric | Type | Unit | Attributes | Notes |
| --- | --- | --- | --- | --- |
| `go.goroutine.count` | Gauge | `{goroutine}` | — | Goroutine leak detection |
| `go.memory.used` | Gauge | `By` | `memory.type` | Runtime memory in use |
| `go.memory.limit` | Gauge | `By` | — | Configured soft memory limit, if any |
| `go.memory.allocated` | Counter | `By` | — | Cumulative heap allocation |
| `go.memory.allocations` | Counter | `{allocation}` | — | Allocation count |
| `go.memory.gc.goal` | Gauge | `By` | — | Heap target at end of GC |
| `go.processor.limit` | Gauge | `{thread}` | — | GOMAXPROCS |
| `go.config.gogc` | Gauge | `%` | — | GOGC target |
| `go.schedule.duration` | Histogram | `s` | — | Scheduler runnable wait |
| `process.cpu.time` | Counter | `s` | `cpu.mode=user` | From `runtime/metrics` CPU classes. Go exposes user/GC/idle time, not a user/system split; the collector reports application user time only |
| `process.memory.usage` | Gauge | `By` | — | RSS from `/proc/self/statm` (Linux); omitted elsewhere |
| `process.open_file_descriptors` | Gauge | `{fd}` | — | `/proc/self/fd` (Linux); omitted elsewhere |
| `mcp_relay.build_info` | Gauge | `1` | `service.version`, `service.commit`, `go.version`, `deployment.environment` | Constant `1`; join target for version drift alerts |
| `mcp_relay.metrics.labels.saturated` | Counter | `{event}` | `mcp_relay.dimension` (`server`, `tool`) | Cardinality guard |

`go.memory.gc.cycles`, `go.memory.gc.pause.duration` and `go.cpu.time` are
opt-in in the runtime instrumentation and are not enabled by default.

Host-level CPU, disk and network are **not** the API's job. In container
deployments they come from cAdvisor/kubelet or the OTel Collector
`hostmetrics` receiver. Keeping them out of the binary is deliberate: a Go
process cannot portably report host counters, and duplicating them creates
two disagreeing sources.

### 6.2 Inbound HTTP

Recorded by a thin middleware wrapped around the chi router (no `otelhttp`
dependency). chi resolves the route *inside* `ServeHTTP`, so `http.route` is
read from `chi.RouteContext(r.Context()).RoutePattern()` after the handler
returns. `/api/profiles/{profileId}/mcp` is therefore one series, not one per
profile. One consequence: `http.server.active_requests` carries the method but
not the route, because the active count is incremented before routing.

| Metric | Type | Unit | Attributes |
| --- | --- | --- | --- |
| `http.server.request.duration` | Histogram | `s` | `http.request.method`, `http.route`, `http.response.status_code`, `network.protocol.version`, `error.type` |
| `http.server.active_requests` | UpDownCounter | `{request}` | `http.request.method` (the route pattern is not resolved until the handler returns) |
| `http.server.request.body.size` | Histogram | `By` | `http.request.method`, `http.route` |
| `http.server.response.body.size` | Histogram | `By` | `http.request.method`, `http.route` |
| `mcp_relay.panics` | Counter | `{panic}` | `http.route`, `http.request.method` |

Health and readiness probes are included; dashboards exclude them with
`http_route!~"/api/(health|ready)"`.

### 6.3 Database

`otelpgx` covers query durations; pool gauges come from `pgxpool.Stat()` and are
cheap enough to read at scrape time.

| Metric | Type | Unit | Attributes | Notes |
| --- | --- | --- | --- | --- |
| `db.client.operation.duration` | Histogram | `s` | `db.system.name=postgresql`, `db.operation.name`, `db.namespace`, `error.type` | No SQL text, no table names |
| `db.client.connection.count` | Gauge | `{connection}` | `state=idle\|used` | From `pool.Stat()` |
| `db.client.connection.max` | Gauge | `{connection}` | — | Pool ceiling |
| `db.client.connection.wait_time` | Counter | `s` | — | Cumulative acquire wait from `pgxpool.Stat().AcquireDuration()`; divide its rate by DB operation rate for wait per operation |

`db.operation.name` is the verb (`SELECT`, `INSERT`, `UPDATE`, `DELETE`), not
the statement. If a specific query becomes a hotspot, it gets found via traces,
not via metric labels.

### 6.4 Outbound HTTP

One client wrapper, used by the AI client, OIDC discovery, OAuth token
endpoints, S3, SES and task webhooks.

| Metric | Type | Unit | Attributes |
| --- | --- | --- | --- |
| `http.client.request.duration` | Histogram | `s` | `http.request.method`, `server.address`, `server.port`, `http.response.status_code`, `error.type`, `mcp_relay.dependency` |
| `http.client.request.body.size` | Histogram | `By` | `mcp_relay.dependency` |

`server.address` is the upstream hostname, which is bounded by configuration
(registry servers, IdP, object store). It must never be a full URL: paths on
webhook targets and OAuth endpoints would explode cardinality and leak secrets.

### 6.5 MCP protocol boundary

These are the MCP conventions, not custom names:

| Metric | Type | Unit | Attributes |
| --- | --- | --- | --- |
| `mcp.server.operation.duration` | Histogram | `s` | `mcp.method.name`, `gen_ai.tool.name` (for `tools/call`), `gen_ai.operation.name` (`execute_tool`), `rpc.status_code`, `error.type`, `mcp.protocol.version`, plus `mcp_relay.surface` |
| `mcp.client.operation.duration` | Histogram | `s` | Same as above, plus `mcp_relay.server.name`, `server.address`, `server.port` |
| `mcp.server.session.duration` | Histogram | `s` | `mcp_relay.surface`, `mcp.protocol.version`, `error.type` |

Deliberate omissions:

- No `mcp.client.session.duration`: the proxy opens one connection per
  operation (`mcpclient.Proxy` says so explicitly), so upstream sessions are
  per-call and the metric would duplicate `mcp.client.operation.duration`.
- No `mcp.session.id` metric attribute: unbounded, and session debugging is a
  log/trace job.

Server-side instrumentation is recorded once per JSON-RPC message in
`mcpprofiles`, after the result is known, so `gen_ai.tool.name` and the mapped
registry server can be attached. One `tools/list` fanout is one server-side
operation and N outbound client operations; keeping both layers is what makes
the fanout visible.

## 7. Product metrics

### 7.1 MCP usage

The canonical "how many times, for which server, which tool" counter.

| Metric | Type | Unit | Attributes | Source |
| --- | --- | --- | --- | --- |
| `mcp_relay.mcp.tool.calls` | Counter | `{call}` | `mcp_relay.server.name`, `mcp_relay.tool.name`, `mcp_relay.surface`, `mcp_relay.auth.type`, `mcp_relay.outcome`, `error.type` | `Session.CallTool` / handler after result |
| `mcp_relay.mcp.tool.denied` | Counter | `{call}` | `mcp_relay.server.name`, `mcp_relay.tool.name`, `mcp_relay.surface`, `reason` = `not_in_profile`, `unknown_tool`, `unknown_server` | `Session.CallTool` filter failures |
| `mcp_relay.mcp.tools.listed` | Counter | `{tool}` | `mcp_relay.server.name`, `mcp_relay.surface`, `mcp_relay.outcome` | Adds the number of tools a `tools/list` exposed |
| `mcp_relay.mcp.sessions.active` | UpDownCounter | `{session}` | `mcp_relay.surface` | Streamable/SSE session open/close |

There is deliberately no `mcp_relay.mcp.tool.errors`: an error is
`mcp_relay.mcp.tool.calls{outcome="error"}`, split by `error.type`.

`mcp_relay.mcp.tool.calls` intentionally coexists with the semconv histogram's
`_count`. The histogram is the protocol view, with semconv-mandated attributes;
the counter is the product view, with the surface, auth type and a stable
outcome enum. Keeping them separate means a future semconv change cannot break
dashboards.

`mcp_relay.mcp.tools.listed` counts tools returned, not list operations. An
empty `allowed_tools` list deliberately exposes zero tools, so this counter is
also how you spot a profile whose installations are enabled but expose nothing.

### 7.2 Registry and inventory

Observable gauges over Postgres. They are the same on every replica, so
dashboards must aggregate with `max`, never `sum`.

| Metric | Type | Unit | Attributes | Query shape |
| --- | --- | --- | --- | --- |
| `mcp_relay.registry.servers` | Gauge | `{server}` | `server.status` = `pending\|published\|rejected\|draft` | `SELECT status, count(*) FROM mcp_servers GROUP BY status` |
| `mcp_relay.registry.installations` | Gauge | `{installation}` | `installation.status` = `draft\|installed\|active`, `mcp_relay.auth.type` | `profile_servers JOIN mcp_servers` |
| `mcp_relay.registry.server.tools` | Gauge | `{tool}` | `mcp_relay.server.name` | Tool count from `tools_metadata` |
| `mcp_relay.profiles` | Gauge | `{profile}` | `profile.visibility` = `public\|private` | `profiles.is_public` |
| `mcp_relay.users` | Gauge | `{user}` | — | `SELECT count(*) FROM users` |
| `mcp_relay.api_keys` | Gauge | `{key}` | — | Active (non-expired) keys |
| `mcp_relay.oauth.clients` | Gauge | `{client}` | — | `oauth_clients` count |

These must **not** run a query per scrape. A background refresher runs every
`METRICS_COLLECT_INTERVAL` (default 60s, 5s timeout), stores an immutable
snapshot, and the observable gauges read that snapshot. A slow database must
never make `/metrics` hang or amplify load.

### 7.3 Authentication and security

| Metric | Type | Unit | Attributes |
| --- | --- | --- | --- |
| `mcp_relay.auth.attempts` | Counter | `{attempt}` | `mcp_relay.principal.type`, `mcp_relay.outcome`, `reason` = `missing`, `expired`, `invalid`, `rbac_denied`, `profile_not_found` |
| `mcp_relay.webhook.invocations` | Counter | `{invocation}` | `mcp_relay.outcome`, `reason` = `expired`, `bad_signature`, `unknown_user`, `unknown_task` |
| `mcp_relay.oauth.token.refresh` | Counter | `{refresh}` | `mcp_relay.outcome`, `error.type` |

RBAC denials are not a separate metric in v1; `401`/`403` remain visible on
`http.server.request.duration` and in audit events.

`reason` is the only place a denial explanation appears; the error message text
is never a label.

### 7.4 Task runs

| Metric | Type | Unit | Attributes | Source |
| --- | --- | --- | --- | --- |
| `mcp_relay.task.runs.started` | Counter | `{run}` | — | Runner dequeue |
| `mcp_relay.task.runs.finished` | Counter | `{run}` | `run.status` = `completed\|failed\|stopped` | Terminal transition |
| `mcp_relay.task.run.duration` | Histogram | `s` | `run.status` | `started_at` → `completed_at` |
| `mcp_relay.task.run.tool_calls` | Histogram | `{call}` | `run.status` | `runs.tool_calls_count` |
| `mcp_relay.task.run.inference_turns` | Histogram | `{turn}` | `run.status` | `runs.inference_turns` |
| `mcp_relay.task.active_runs` | UpDownCounter | `{run}` | — | Replica-local; sum across replicas |
| `mcp_relay.task.tool_search` | Counter | `{search}` | `mcp_relay.outcome` = `success` / `no_match` | Deferred tool searches when `TASK_TOOL_SEARCH` is on |
| `mcp_relay.task.tool_search.loaded` | Histogram | `{tool}` | — | Tools newly loaded by one search |
| `mcp_relay.task.output.deliveries` | Counter | `{delivery}` | `mcp_relay.output.action`, `mcp_relay.outcome`, `error.type` | Output handlers |

`input_wait` is not a terminal status. A run that parks waiting for input is
counted as finished only when it reaches `completed`, `failed` or `stopped`;
otherwise the success ratio would be wrong.

Started minus finished is not "in flight" across restarts, which is why
`active_runs` exists as a separate gauge.

### 7.5 GenAI

Aligned with the GenAI conventions rather than custom names, so a future
`otelopenai`-style instrumentation can take over without a dashboard rewrite.

| Metric | Type | Unit | Attributes |
| --- | --- | --- | --- |
| `gen_ai.client.operation.duration` | Histogram | `s` | `gen_ai.operation.name=chat`, `gen_ai.provider.name`, `gen_ai.request.model`, `error.type` |
| `gen_ai.client.token.usage` | Histogram | `{token}` | `gen_ai.token.type=input\|output`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.operation.name=chat` |

`gen_ai.provider.name` uses `anthropic`, `openai`, `aws.bedrock` and
`openai_compatible` (the last is a custom value because the configured provider
type is `openai-compatible`). `internal/ai` already parses
`prompt_tokens`/`completion_tokens` for OpenAI-compatible providers and
`InputTokens`/`OutputTokens` for Bedrock, so this is instrumentation only — no
new plumbing.

## 8. Export and configuration

One metrics pipeline, two sinks. Defaults are chosen so a bare `docker compose
up` produces something scrapeable without editing config.

| Variable | Default | Meaning |
| --- | --- | --- |
| `METRICS_ENABLED` | `true` (forced `false` when `NODE_ENV=test`) | Master switch; a no-op meter provider when off |
| `METRICS_EXPORTER` | `prometheus` | `prometheus`, `otlp`, `both`, `none` |
| `METRICS_ADDR` | `127.0.0.1:9464` | Admin listener for the Prometheus endpoint; containers set `0.0.0.0:9464` |
| `METRICS_PATH` | `/metrics` | Scrape path on the admin listener |
| `METRICS_BEARER_TOKEN` | empty | When set, require `Authorization: Bearer` on scrape |
| `METRICS_COLLECT_INTERVAL` | `60s` | DB inventory snapshot refresh |
| `METRICS_TOOL_LABELS` | `true` | Emit `mcp_relay.tool.name` |
| `METRICS_MAX_SERVERS` | `500` | Label guard cap |
| `METRICS_MAX_TOOLS` | `2000` | Label guard cap |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | empty | OTLP/HTTP collector endpoint |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | Validated for forward compatibility; only HTTP/protobuf and HTTP/JSON are accepted |
| `OTEL_SERVICE_NAME` | `mcp-relay` | Resource attribute |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60s` | OTLP push interval |

Design decisions:

- **Separate admin listener by default.** `/metrics` exposes registry server
  names and traffic volume. It does not belong on the public API port, where it
  would be one missing reverse-proxy rule away from the internet. Binding to
  loopback is safe by default; container images set `METRICS_ADDR=0.0.0.0:9464`
  and rely on the network policy.
- **Prometheus first, OTLP supported.** The Prometheus exporter lives in the
  OTel Go SDK, so supporting both costs little. OTLP push exists for operators
  who already run a collector and want resource attributes.
- **One meter provider, shared resource.** Resource attributes:
  `service.name`, `service.version`, `service.commit`, `deployment.environment`,
  `service.instance.id` (hostname + pid, or a random UUID at boot).
- **Delta vs cumulative is not exposed as a choice.** The Prometheus exporter
  reports cumulative sums; OTLP uses the SDK default. Dashboards assume
  `rate()`/`increase()` over counters.
- **No `/metrics` on the main router in v1.** Environments that cannot expose a
  second port need a config flag that mounts the handler on the API router; that
  flag is deliberate future work, not the default (open question 2).

## 9. Dashboards and example queries

The v1 dashboard is checked in at
[`hack/grafana/dashboards/mcp-relay.json`](../../hack/grafana/dashboards/mcp-relay.json)
and provisioned by the compose stack (`make obs`). It covers the first two
dashboards below; upstream health and task detail are panels rather than
separate dashboards.

Four dashboards, in this order:

1. **Platform overview** — request rate by route, p50/p95/p99, 5xx ratio,
   in-flight requests, panic count, goroutines, heap, DB pool used/max, DB
   acquire wait p95, DB errors.
2. **MCP usage** — tool calls/min by server, top tools, error ratio by server,
   p95 upstream latency by server, denied calls by reason, active sessions,
   published servers with zero traffic.
3. **Upstream health** — per-server success ratio and latency from
   `mcp.client.operation.duration`, `error.type` breakdown, `tools/list`
   failures, OAuth refresh failures.
4. **Tasks and GenAI** — run starts/finishes by status, success ratio, duration
   percentiles, tool calls and inference turns per run, tokens/hour by type and
   model, output delivery failures.

Representative PromQL (names shown in translated Prometheus form):

```promql
# Tool calls per minute, top 10 servers
topk(10, sum by (mcp_relay_server_name) (
  rate(mcp_relay_mcp_tool_calls_total[5m])
))

# Error ratio by server
sum by (mcp_relay_server_name) (
  rate(mcp_relay_mcp_tool_calls_total{mcp_relay_outcome="error"}[5m])
)
/
sum by (mcp_relay_server_name) (
  rate(mcp_relay_mcp_tool_calls_total[5m])
)

# p95 upstream tool latency by server
histogram_quantile(0.95, sum by (le, mcp_relay_server_name) (
  rate(mcp_client_operation_duration_seconds_bucket{mcp_method_name="tools/call"}[5m])
))

# Task success ratio
sum(rate(mcp_relay_task_runs_finished_total{run_status="completed"}[15m]))
/
sum(rate(mcp_relay_task_runs_finished_total[15m]))

# Tokens per hour
sum by (gen_ai_token_type) (increase(gen_ai_client_token_usage_sum[1h]))

# DB pool saturation
max by (state) (db_client_connection_count{state="used"})
/
max(db_client_connection_max)
```

"Published servers with zero traffic" is not expressible cleanly in PromQL
because the registry gauge and the call counter have different label sets; do it
as a Grafana table panel that joins the registry gauge against
`sum by (mcp_relay_server_name) (increase(...[1h]))` and filters empty values.

## 10. Implementation plan

| Phase | Scope | Exit criteria |
| --- | --- | --- |
| **0. Foundation** | `internal/telemetry` package; config keys; exporters; resource attrs; `build_info`; runtime/process collector; HTTP server metrics; panic counter; admin listener; graceful shutdown flush | `/metrics` exposes runtime and HTTP series; tests assert the metric-name allow-list |
| **1. Infrastructure** | `otelpgx` and pool gauges; wrapped outbound HTTP client with `mcp_relay.dependency`; MCP boundary histograms in `mcpprofiles`, `mcpclient`, `mcpsse`; `ServerConfig.ServerName` | Drill-down works: inbound request → N upstream calls → DB queries |
| **2. Product** | Tool-call/denied/listed counters, active sessions, auth and webhook counters, OAuth refresh, run lifecycle, GenAI tokens, label guard, inventory collector | Every metric in §7 exists and survives a `NODE_ENV=test` run; cardinality test |
| **3. Operability** | Grafana dashboard JSON in the repo, Prometheus alert rules, optional `prometheus` + `grafana` compose profile, docs in README, compose env for `METRICS_ADDR` | Overview, MCP usage and tasks dashboards render from a local stack |

Estimated effort: phase 0–1 about two days, phase 2 about two days, phase 3 one
day. Phase 1 is the point where the design starts paying rent: it explains
where tool-call latency goes without adding a single business label.

## 11. Rejected alternatives

| Alternative | Why not |
| --- | --- |
| Per-user or per-profile labels, or "active users" as a metric | Unbounded cardinality and privacy exposure; audit_logs is the right store |
| `mcp_relay.profile.name` on tool calls | A profile is a personal access path, not a product dimension; use server + surface |
| Counting calls in a Prometheus-only client (`client_golang`) alongside OTel | Two instrumentation APIs, two consistency stories; OTel SDK's Prometheus exporter is sufficient |
| Deriving metrics from access logs | No tool attribution, lossy, and requires an aggregator; instrument at the call site instead |
| Estimated cost per model call in metrics | Pricing tables age badly; export tokens and let the consumer price them |
| A `status` label on HTTP metrics mirroring the raw code | `http.response.status_code` is already exact; a class label duplicates it |
| Per-request `session.id` exemplars before traces exist | No trace to link to; see tracing design |

## 12. Open questions

1. **Per-profile usage:** is audit-derived analytics (an admin "usage" view)
   required, or is server/tool aggregation enough for v1? If yes, the
   `tool_call_executed` event needs the resolved registry server and denied
   calls, as noted in §2.
2. **Single-port deployments:** do we add `METRICS_ON_MAIN_ROUTER` for
   environments that cannot expose a second port, or document a sidecar?
3. **Defaults in Docker:** should the shipped `docker-compose.yml` publish
   `9464` and include an optional Prometheus + Grafana profile, or stay minimal?
4. **Tool labels:** keep them on by default for self-hosted installs, or make
   the server-only view the default to keep series counts predictable?
5. **Retention and aggregation:** do we expect operators to run Prometheus
   locally, or should the API also expose a coarse daily rollup for consoles?
6. **Semconv version pin:** pin `mcpconv` and GenAI attribute versions in the
   telemetry package and document upgrades as a metric-contract change.

## 13. Implementation notes (v1)

Delivered in `internal/telemetry`, wired from `cmd/api/main.go` and
`internal/app/app.go`:

- Prometheus scrape on `METRICS_ADDR` through a dedicated admin listener, with
  optional bearer auth; OTLP/HTTP push through the same SDK.
- Runtime, HTTP, database (via `otelpgx`), outbound HTTP, MCP boundary, tool
  usage, auth/webhook/refresh, task runs, output delivery and GenAI metrics.
- A 60-second inventory collector that snapshots registry and adoption counts;
  scrapes never hit Postgres.
- Label guards for server and tool names, with
  `mcp_relay.metrics.labels.saturated` when a cap is hit.
- Unit tests assert the Prometheus translation of the contract, chi route
  labelling, the label cap and disabled-provider safety.

Known gaps, deferred deliberately:

- A `CallToolResult` with `isError: true` is a successful transport call and is
  counted as `outcome=success`; only transport and JSON-RPC errors count as
  `error`. Parsing tool results for business errors would mix protocol and
  product semantics and is not worth it in v1.
- `admin_test` calls made by the registry tool-discovery routes are visible in
  `mcp.client.operation.duration` but not in `mcp_relay.mcp.tool.calls`, because
  they do not go through a profile session.
- RBAC denials are not split out as a metric.
- HTTP `active_requests` is labelled by method only (see §6.2).
- Runtime GC cycle/pause metrics require
  `OTEL_GO_X_RUNTIME_METRICS_OPTIN`; the dashboard does not depend on them.
- Deferred tool loading (`TASK_TOOL_SEARCH`, on by default) advertises only a
  local `tool_search` tool until the model asks for tools; its search/loaded
  counters are in §7.4.
