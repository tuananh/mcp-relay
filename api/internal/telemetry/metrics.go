package telemetry

import (
	"context"
	"errors"
	"strconv"
	"sync"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/metric/noop"
)

// Attribute keys used by the metric contract. Keep these in sync with
// docs/spec/metrics.md.
var (
	AttrServerName          = attribute.Key("mcp_relay.server.name")
	AttrToolName            = attribute.Key("mcp_relay.tool.name")
	AttrSurface             = attribute.Key("mcp_relay.surface")
	AttrOutcome             = attribute.Key("mcp_relay.outcome")
	AttrPrincipalType       = attribute.Key("mcp_relay.principal.type")
	AttrAuthType            = attribute.Key("mcp_relay.auth.type")
	AttrOutputAction        = attribute.Key("mcp_relay.output.action")
	AttrDependency          = attribute.Key("mcp_relay.dependency")
	AttrDimension           = attribute.Key("mcp_relay.dimension")
	AttrReason              = attribute.Key("reason")
	AttrErrorType           = attribute.Key("error.type")
	AttrHTTPMethod          = attribute.Key("http.request.method")
	AttrHTTPRoute           = attribute.Key("http.route")
	AttrHTTPStatusCode      = attribute.Key("http.response.status_code")
	AttrHTTPProtocolVersion = attribute.Key("network.protocol.version")
	AttrServerAddress       = attribute.Key("server.address")
	AttrServerPort          = attribute.Key("server.port")
	AttrMCPMethodName       = attribute.Key("mcp.method.name")
	AttrMCPProtocolVersion  = attribute.Key("mcp.protocol.version")
	AttrRPCStatusCode       = attribute.Key("rpc.status_code")
	AttrGenAIToolName       = attribute.Key("gen_ai.tool.name")
	AttrGenAIOperationName  = attribute.Key("gen_ai.operation.name")
	AttrGenAIProviderName   = attribute.Key("gen_ai.provider.name")
	AttrGenAIRequestModel   = attribute.Key("gen_ai.request.model")
	AttrGenAITokenType      = attribute.Key("gen_ai.token.type")
	AttrServerStatus        = attribute.Key("server.status")
	AttrInstallationStatus  = attribute.Key("installation.status")
	AttrProfileVisibility   = attribute.Key("profile.visibility")
	AttrRunStatus           = attribute.Key("run.status")
	AttrConnectionState     = attribute.Key("state")
	AttrBuildVersion        = attribute.Key("service.version")
	AttrBuildCommit         = attribute.Key("service.commit")
	AttrBuildGoVersion      = attribute.Key("go.version")
	AttrBuildEnvironment    = attribute.Key("deployment.environment")
)

// Surface values describe where an MCP operation came from.
const (
	SurfaceProfileJSONRPC    = "profile_jsonrpc"
	SurfaceProfileStreamable = "profile_streamable"
	SurfaceProfileSSE        = "profile_sse"
	SurfaceServerSSE         = "server_sse"
	SurfaceTask              = "task"
	SurfaceAdminTest         = "admin_test"
)

// Outcome values.
const (
	OutcomeSuccess = "success"
	OutcomeError   = "error"
	OutcomeDenied  = "denied"
)

// Denial reasons.
const (
	ReasonNotInProfile  = "not_in_profile"
	ReasonUnknownTool   = "unknown_tool"
	ReasonUnknownServer = "unknown_server"
)

var durationBuckets = []float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300}
var tokenBuckets = []float64{1, 4, 16, 64, 256, 1024, 4096, 16384, 65536, 262144, 1048576, 4194304, 16777216, 67108864}
var smallCountBuckets = []float64{0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 100}

// Metrics is the set of instruments described by the metrics specification.
type Metrics struct {
	// Platform: inbound HTTP.
	HTTPServerDuration         metric.Float64Histogram
	HTTPServerActiveRequests   metric.Int64UpDownCounter
	HTTPServerRequestBodySize  metric.Int64Histogram
	HTTPServerResponseBodySize metric.Int64Histogram
	Panics                     metric.Int64Counter

	// Platform: outbound HTTP and MCP.
	HTTPClientDuration         metric.Float64Histogram
	MCPClientOperationDuration metric.Float64Histogram
	MCPServerOperationDuration metric.Float64Histogram
	MCPServerSessionDuration   metric.Float64Histogram

	// Product: MCP usage.
	ToolCalls      metric.Int64Counter
	ToolDenied     metric.Int64Counter
	ToolsListed    metric.Int64Counter
	ActiveSessions metric.Int64UpDownCounter

	// Product: auth and delivery.
	AuthAttempts       metric.Int64Counter
	WebhookInvocations metric.Int64Counter
	OAuthTokenRefresh  metric.Int64Counter
	OutputDeliveries   metric.Int64Counter

	// Product: task runs.
	TaskRunsStarted       metric.Int64Counter
	TaskRunsFinished      metric.Int64Counter
	TaskRunDuration       metric.Float64Histogram
	TaskRunToolCalls      metric.Int64Histogram
	TaskRunInferenceTurns metric.Int64Histogram
	TaskActiveRuns        metric.Int64UpDownCounter
	ToolSearchCalls       metric.Int64Counter
	ToolSearchLoaded      metric.Int64Histogram

	// Product: GenAI.
	GenAIDuration   metric.Float64Histogram
	GenAITokenUsage metric.Int64Histogram

	// Cardinality guard visibility.
	LabelsSaturated metric.Int64Counter

	// Product: inventory (registered by StartInventory).
	RegistryServers       metric.Int64ObservableGauge
	RegistryInstallations metric.Int64ObservableGauge
	RegistryServerTools   metric.Int64ObservableGauge
	Profiles              metric.Int64ObservableGauge
	Users                 metric.Int64ObservableGauge
	APIKeys               metric.Int64ObservableGauge
	OAuthClients          metric.Int64ObservableGauge

	toolLabels bool
	servers    *labelGuard
	tools      *labelGuard
}

func newMetrics(m meter, toolLabels bool, maxServers, maxTools int) *Metrics {
	if maxServers <= 0 {
		maxServers = 500
	}
	if maxTools <= 0 {
		maxTools = 2000
	}
	mm := &Metrics{toolLabels: toolLabels}

	mm.HTTPServerDuration = floatHistogram(m, "http.server.request.duration",
		"Duration of inbound HTTP server requests.", "s", durationBuckets)
	mm.HTTPServerActiveRequests = intUpDownCounter(m, "http.server.active_requests",
		"Number of inbound HTTP requests currently in flight.", "{request}")
	mm.HTTPServerRequestBodySize = intHistogram(m, "http.server.request.body.size",
		"Size of inbound HTTP request bodies.", "By", nil)
	mm.HTTPServerResponseBodySize = intHistogram(m, "http.server.response.body.size",
		"Size of outbound HTTP response bodies.", "By", nil)
	mm.Panics = intCounter(m, "mcp_relay.panics", "Number of recovered HTTP handler panics.", "{panic}")

	mm.HTTPClientDuration = floatHistogram(m, "http.client.request.duration",
		"Duration of outbound HTTP client requests.", "s", durationBuckets)
	mm.MCPClientOperationDuration = floatHistogram(m, "mcp.client.operation.duration",
		"Duration of outbound MCP operations as observed by the relay.", "s", durationBuckets)
	mm.MCPServerOperationDuration = floatHistogram(m, "mcp.server.operation.duration",
		"Duration of inbound MCP operations as observed by the relay.", "s", durationBuckets)
	mm.MCPServerSessionDuration = floatHistogram(m, "mcp.server.session.duration",
		"Duration of inbound MCP sessions.", "s", durationBuckets)

	mm.ToolCalls = intCounter(m, "mcp_relay.mcp.tool.calls", "Number of MCP tool calls.", "{call}")
	mm.ToolDenied = intCounter(m, "mcp_relay.mcp.tool.denied", "Number of MCP tool calls denied before execution.", "{call}")
	mm.ToolsListed = intCounter(m, "mcp_relay.mcp.tools.listed", "Number of tools exposed by MCP tool listings.", "{tool}")
	mm.ActiveSessions = intUpDownCounter(m, "mcp_relay.mcp.sessions.active", "Number of active inbound MCP sessions.", "{session}")

	mm.AuthAttempts = intCounter(m, "mcp_relay.auth.attempts", "Number of authentication attempts.", "{attempt}")
	mm.WebhookInvocations = intCounter(m, "mcp_relay.webhook.invocations", "Number of signed webhook invocations.", "{invocation}")
	mm.OAuthTokenRefresh = intCounter(m, "mcp_relay.oauth.token.refresh", "Number of upstream OAuth token refreshes.", "{refresh}")
	mm.OutputDeliveries = intCounter(m, "mcp_relay.task.output.deliveries", "Number of task output deliveries.", "{delivery}")

	mm.TaskRunsStarted = intCounter(m, "mcp_relay.task.runs.started", "Number of task runs started.", "{run}")
	mm.TaskRunsFinished = intCounter(m, "mcp_relay.task.runs.finished", "Number of task runs finished.", "{run}")
	mm.TaskRunDuration = floatHistogram(m, "mcp_relay.task.run.duration", "Task run duration.", "s", durationBuckets)
	mm.TaskRunToolCalls = intHistogram(m, "mcp_relay.task.run.tool_calls", "Tool calls per task run.", "{call}", smallCountBuckets)
	mm.TaskRunInferenceTurns = intHistogram(m, "mcp_relay.task.run.inference_turns", "Inference turns per task run.", "{turn}", smallCountBuckets)
	mm.TaskActiveRuns = intUpDownCounter(m, "mcp_relay.task.active_runs", "Number of task runs currently executing.", "{run}")
	mm.ToolSearchCalls = intCounter(m, "mcp_relay.task.tool_search", "Number of deferred MCP tool searches.", "{search}")
	mm.ToolSearchLoaded = intHistogram(m, "mcp_relay.task.tool_search.loaded", "Number of tools loaded by one deferred tool search.", "{tool}", smallCountBuckets)

	mm.GenAIDuration = floatHistogram(m, "gen_ai.client.operation.duration", "GenAI request duration.", "s", durationBuckets)
	mm.GenAITokenUsage = intHistogram(m, "gen_ai.client.token.usage", "GenAI token usage.", "{token}", tokenBuckets)

	mm.LabelsSaturated = intCounter(m, "mcp_relay.metrics.labels.saturated", "Number of observations collapsed into _other by the label guard.", "{event}")

	mm.RegistryServers = intObservableGauge(m, "mcp_relay.registry.servers", "Registered MCP servers by status.", "{server}")
	mm.RegistryInstallations = intObservableGauge(m, "mcp_relay.registry.installations", "Server installations by status and auth type.", "{installation}")
	mm.RegistryServerTools = intObservableGauge(m, "mcp_relay.registry.server.tools", "Cached tool count per registry server.", "{tool}")
	mm.Profiles = intObservableGauge(m, "mcp_relay.profiles", "Profiles by visibility.", "{profile}")
	mm.Users = intObservableGauge(m, "mcp_relay.users", "Number of users.", "{user}")
	mm.APIKeys = intObservableGauge(m, "mcp_relay.api_keys", "Number of API keys.", "{key}")
	mm.OAuthClients = intObservableGauge(m, "mcp_relay.oauth.clients", "Number of OAuth clients.", "{client}")

	mm.servers = newLabelGuard("server", maxServers, mm)
	mm.tools = newLabelGuard("tool", maxTools, mm)
	return mm
}

// ServerLabel returns a bounded server label.
func (m *Metrics) ServerLabel(ctx context.Context, name string) string {
	if m == nil || m.servers == nil {
		return name
	}
	return m.servers.value(ctx, name)
}

// ToolLabel returns a bounded tool label and whether tool labels are enabled.
func (m *Metrics) ToolLabel(ctx context.Context, tool string) (string, bool) {
	if m == nil || !m.toolLabels || m.tools == nil {
		return "", false
	}
	return m.tools.value(ctx, tool), true
}

type labelGuard struct {
	mu        sync.Mutex
	dimension string
	max       int
	seen      map[string]struct{}
	metrics   *Metrics
}

func newLabelGuard(dimension string, max int, m *Metrics) *labelGuard {
	return &labelGuard{dimension: dimension, max: max, seen: make(map[string]struct{}), metrics: m}
}

func (g *labelGuard) value(ctx context.Context, v string) string {
	if v == "" {
		return "_other"
	}
	g.mu.Lock()
	if _, ok := g.seen[v]; ok {
		g.mu.Unlock()
		return v
	}
	if len(g.seen) >= g.max {
		g.mu.Unlock()
		g.metrics.LabelsSaturated.Add(ctx, 1, metric.WithAttributes(AttrDimension.String(g.dimension)))
		return "_other"
	}
	g.seen[v] = struct{}{}
	g.mu.Unlock()
	return v
}

// meter narrows the metric.Meter surface used by newMetrics.
type meter = metric.Meter

func intCounter(m meter, name, desc, unit string) metric.Int64Counter {
	c, err := m.Int64Counter(name, metric.WithDescription(desc), metric.WithUnit(unit))
	if err != nil {
		otel.Handle(err)
		n, _ := noop.NewMeterProvider().Meter(instrumentationScope).Int64Counter(name)
		return n
	}
	return c
}

func intUpDownCounter(m meter, name, desc, unit string) metric.Int64UpDownCounter {
	c, err := m.Int64UpDownCounter(name, metric.WithDescription(desc), metric.WithUnit(unit))
	if err != nil {
		otel.Handle(err)
		n, _ := noop.NewMeterProvider().Meter(instrumentationScope).Int64UpDownCounter(name)
		return n
	}
	return c
}

func intHistogram(m meter, name, desc, unit string, buckets []float64) metric.Int64Histogram {
	opts := []metric.Int64HistogramOption{metric.WithDescription(desc), metric.WithUnit(unit)}
	if len(buckets) > 0 {
		opts = append(opts, metric.WithExplicitBucketBoundaries(buckets...))
	}
	h, err := m.Int64Histogram(name, opts...)
	if err != nil {
		otel.Handle(err)
		n, _ := noop.NewMeterProvider().Meter(instrumentationScope).Int64Histogram(name)
		return n
	}
	return h
}

func floatHistogram(m meter, name, desc, unit string, buckets []float64) metric.Float64Histogram {
	opts := []metric.Float64HistogramOption{metric.WithDescription(desc), metric.WithUnit(unit)}
	if len(buckets) > 0 {
		opts = append(opts, metric.WithExplicitBucketBoundaries(buckets...))
	}
	h, err := m.Float64Histogram(name, opts...)
	if err != nil {
		otel.Handle(err)
		n, _ := noop.NewMeterProvider().Meter(instrumentationScope).Float64Histogram(name)
		return n
	}
	return h
}

func intObservableGauge(m meter, name, desc, unit string) metric.Int64ObservableGauge {
	g, err := m.Int64ObservableGauge(name, metric.WithDescription(desc), metric.WithUnit(unit))
	if err != nil {
		otel.Handle(err)
		n, _ := noop.NewMeterProvider().Meter(instrumentationScope).Int64ObservableGauge(name)
		return n
	}
	return g
}

// RPCError is implemented by errors that carry a JSON-RPC error code.
type RPCError interface {
	RPCStatusCode() int
}

// ObserveMCPServer records one inbound MCP operation.
func (m *Metrics) ObserveMCPServer(ctx context.Context, surface, method, tool, server string, d time.Duration, err error) {
	attrs := []attribute.KeyValue{
		AttrSurface.String(surface),
		AttrMCPMethodName.String(method),
	}
	if method == "tools/call" {
		attrs = append(attrs, AttrGenAIOperationName.String("execute_tool"))
	}
	if server != "" {
		attrs = append(attrs, AttrServerName.String(m.ServerLabel(ctx, server)))
	}
	if tool != "" {
		if label, ok := m.ToolLabel(ctx, tool); ok {
			attrs = append(attrs, AttrToolName.String(label))
		}
		attrs = append(attrs, AttrGenAIToolName.String(tool))
	}
	attrs = append(attrs, mcpErrorAttrs(err)...)
	m.MCPServerOperationDuration.Record(ctx, d.Seconds(), metric.WithAttributes(attrs...))
}

// ObserveMCPClient records one outbound MCP operation.
func (m *Metrics) ObserveMCPClient(ctx context.Context, method, tool, server string, d time.Duration, err error) {
	attrs := []attribute.KeyValue{AttrMCPMethodName.String(method)}
	if server != "" {
		attrs = append(attrs, AttrServerName.String(m.ServerLabel(ctx, server)))
	}
	if tool != "" {
		if label, ok := m.ToolLabel(ctx, tool); ok {
			attrs = append(attrs, AttrToolName.String(label))
		}
		attrs = append(attrs, AttrGenAIToolName.String(tool))
	}
	attrs = append(attrs, mcpErrorAttrs(err)...)
	m.MCPClientOperationDuration.Record(ctx, d.Seconds(), metric.WithAttributes(attrs...))
}

// RecordToolCall records the product-level tool call counter.
func (m *Metrics) RecordToolCall(ctx context.Context, server, tool, surface, authType, outcome string, err error) {
	attrs := []attribute.KeyValue{
		AttrSurface.String(surface),
		AttrOutcome.String(outcome),
	}
	if server != "" {
		attrs = append(attrs, AttrServerName.String(m.ServerLabel(ctx, server)))
	}
	if tool != "" {
		if label, ok := m.ToolLabel(ctx, tool); ok {
			attrs = append(attrs, AttrToolName.String(label))
		}
	}
	if authType != "" {
		attrs = append(attrs, AttrAuthType.String(authType))
	}
	attrs = append(attrs, mcpErrorAttrs(err)...)
	m.ToolCalls.Add(ctx, 1, metric.WithAttributes(attrs...))
}

// RecordToolDenied records a tool call rejected before reaching upstream.
func (m *Metrics) RecordToolDenied(ctx context.Context, server, tool, surface, reason string) {
	attrs := []attribute.KeyValue{
		AttrSurface.String(surface),
		AttrOutcome.String(OutcomeDenied),
		AttrReason.String(reason),
	}
	if server != "" {
		attrs = append(attrs, AttrServerName.String(m.ServerLabel(ctx, server)))
	}
	if tool != "" {
		if label, ok := m.ToolLabel(ctx, tool); ok {
			attrs = append(attrs, AttrToolName.String(label))
		}
	}
	m.ToolDenied.Add(ctx, 1, metric.WithAttributes(attrs...))
}

// RecordToolsListed records how many tools a listing exposed for one server.
func (m *Metrics) RecordToolsListed(ctx context.Context, server, surface string, count int) {
	if count <= 0 {
		return
	}
	attrs := []attribute.KeyValue{
		AttrSurface.String(surface),
		AttrOutcome.String(OutcomeSuccess),
	}
	if server != "" {
		attrs = append(attrs, AttrServerName.String(m.ServerLabel(ctx, server)))
	}
	m.ToolsListed.Add(ctx, int64(count), metric.WithAttributes(attrs...))
}

func mcpErrorAttrs(err error) []attribute.KeyValue {
	if err == nil {
		return []attribute.KeyValue{AttrOutcome.String(OutcomeSuccess)}
	}
	errorType := ErrorType(err)
	attrs := []attribute.KeyValue{
		AttrOutcome.String(OutcomeError),
		AttrErrorType.String(errorType),
	}
	var rpcErr RPCError
	if errors.As(err, &rpcErr) {
		code := rpcErr.RPCStatusCode()
		attrs = append(attrs, AttrRPCStatusCode.String(strconv.Itoa(code)))
	}
	return attrs
}

// RecordAuthAttempt records one inbound authentication attempt.
func (m *Metrics) RecordAuthAttempt(ctx context.Context, principalType, outcome, reason string) {
	attrs := []attribute.KeyValue{
		AttrPrincipalType.String(principalType),
		AttrOutcome.String(outcome),
	}
	if reason != "" {
		attrs = append(attrs, AttrReason.String(reason))
	}
	m.AuthAttempts.Add(ctx, 1, metric.WithAttributes(attrs...))
}

// RecordWebhookInvocation records one signed webhook attempt.
func (m *Metrics) RecordWebhookInvocation(ctx context.Context, outcome, reason string) {
	attrs := []attribute.KeyValue{AttrOutcome.String(outcome)}
	if reason != "" {
		attrs = append(attrs, AttrReason.String(reason))
	}
	m.WebhookInvocations.Add(ctx, 1, metric.WithAttributes(attrs...))
}

// RecordOAuthTokenRefresh records an upstream OAuth refresh.
func (m *Metrics) RecordOAuthTokenRefresh(ctx context.Context, err error) {
	m.OAuthTokenRefresh.Add(ctx, 1, metric.WithAttributes(mcpErrorAttrs(err)...))
}

// RecordOutputDelivery records one task output delivery.
func (m *Metrics) RecordOutputDelivery(ctx context.Context, action string, err error) {
	attrs := []attribute.KeyValue{AttrOutputAction.String(action)}
	attrs = append(attrs, mcpErrorAttrs(err)...)
	m.OutputDeliveries.Add(ctx, 1, metric.WithAttributes(attrs...))
}

// ObserveGenAI records one model request and its token usage.
func (m *Metrics) ObserveGenAI(ctx context.Context, provider, model string, inputTokens, outputTokens int, d time.Duration, err error) {
	attrs := []attribute.KeyValue{
		AttrGenAIOperationName.String("chat"),
		AttrGenAIProviderName.String(provider),
	}
	if model != "" {
		attrs = append(attrs, AttrGenAIRequestModel.String(model))
	}
	durationAttrs := append([]attribute.KeyValue{}, attrs...)
	tokenAttrs := append([]attribute.KeyValue{}, attrs...)
	if err != nil {
		durationAttrs = append(durationAttrs, AttrOutcome.String(OutcomeError), AttrErrorType.String(ErrorType(err)))
	} else {
		durationAttrs = append(durationAttrs, AttrOutcome.String(OutcomeSuccess))
	}
	m.GenAIDuration.Record(ctx, d.Seconds(), metric.WithAttributes(durationAttrs...))
	if inputTokens > 0 {
		m.GenAITokenUsage.Record(ctx, int64(inputTokens),
			metric.WithAttributes(append(tokenAttrs, AttrGenAITokenType.String("input"))...))
	}
	if outputTokens > 0 {
		m.GenAITokenUsage.Record(ctx, int64(outputTokens),
			metric.WithAttributes(append(tokenAttrs, AttrGenAITokenType.String("output"))...))
	}
}
