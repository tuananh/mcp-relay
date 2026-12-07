package telemetry

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"go.opentelemetry.io/otel/metric"
)

func testConfig() Config {
	return Config{
		Enabled:         true,
		Exporter:        "prometheus",
		ExportInterval:  time.Hour,
		ToolLabels:      true,
		MaxServers:      10,
		MaxTools:        10,
		ServiceName:     "mcp-relay",
		ServiceVersion:  "test",
		ServiceCommit:   "test",
		Environment:     "test",
		CollectInterval: time.Minute,
	}
}

func scrape(t *testing.T, p *Provider) string {
	t.Helper()
	handler := p.Handler()
	if handler == nil {
		t.Fatal("prometheus handler is nil")
	}
	req := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("scrape status = %d", rec.Code)
	}
	return rec.Body.String()
}

func TestPrometheusContract(t *testing.T) {
	ctx := context.Background()
	p, err := Setup(ctx, testConfig())
	if err != nil {
		t.Fatalf("setup: %v", err)
	}
	defer func() { _ = p.Shutdown(ctx) }()

	m := p.Metrics()
	m.RecordToolCall(ctx, "github", "search", SurfaceProfileJSONRPC, "oauth", OutcomeSuccess, nil)
	m.RecordToolDenied(ctx, "github", "admin", SurfaceTask, ReasonNotInProfile)
	m.RecordToolsListed(ctx, "github", SurfaceProfileJSONRPC, 3)
	m.ObserveMCPServer(ctx, SurfaceProfileJSONRPC, "tools/call", "search", "github", time.Second, nil)
	m.ObserveMCPClient(ctx, "tools/call", "search", "github", time.Second, nil)
	m.ActiveSessions.Add(ctx, 1, metric.WithAttributes(AttrSurface.String(SurfaceProfileStreamable)))
	m.ObserveGenAI(ctx, "openai", "gpt-test", 10, 20, time.Second, nil)
	m.TaskRunsFinished.Add(ctx, 1, metric.WithAttributes(AttrRunStatus.String("completed")))
	m.TaskRunDuration.Record(ctx, 1.0, metric.WithAttributes(AttrRunStatus.String("completed")))
	m.TaskRunToolCalls.Record(ctx, 2, metric.WithAttributes(AttrRunStatus.String("completed")))
	m.ToolSearchCalls.Add(ctx, 1, metric.WithAttributes(AttrOutcome.String(OutcomeSuccess)))
	m.ToolSearchLoaded.Record(ctx, 2)

	body := scrape(t, p)
	for _, want := range []string{
		"mcp_relay_mcp_tool_calls_total",
		"mcp_relay_mcp_tool_denied_total",
		"mcp_relay_mcp_tools_listed_total",
		"mcp_client_operation_duration_seconds_bucket",
		"mcp_server_operation_duration_seconds_bucket",
		"mcp_relay_mcp_sessions_active",
		"mcp_relay_server_name",
		"gen_ai_client_token_usage_sum",
		"gen_ai_client_operation_duration_seconds_bucket",
		"mcp_relay_task_runs_finished_total",
		"mcp_relay_task_run_duration_seconds_bucket",
		"mcp_relay_task_run_tool_calls_bucket",
		"mcp_relay_task_tool_search_total",
		"mcp_relay_task_tool_search_loaded_bucket",
		"go_goroutine_count",
		"mcp_relay_build_info",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("scrape missing %q", want)
		}
	}
	if !strings.Contains(body, `mcp_relay_tool_name="search"`) {
		t.Errorf("tool label missing from scrape")
	}
}

func TestHTTPMiddlewareUsesChiRoutePattern(t *testing.T) {
	ctx := context.Background()
	p, err := Setup(ctx, testConfig())
	if err != nil {
		t.Fatalf("setup: %v", err)
	}
	defer func() { _ = p.Shutdown(ctx) }()

	r := chi.NewRouter()
	r.Use(p.Middleware())
	r.Get("/api/profiles/{profileId}/mcp", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
		_, _ = w.Write([]byte("hello"))
	})

	req := httptest.NewRequest(http.MethodGet, "/api/profiles/abc/mcp", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusTeapot {
		t.Fatalf("status = %d", rec.Code)
	}

	body := scrape(t, p)
	if !strings.Contains(body, `http_route="/api/profiles/{profileId}/mcp"`) {
		t.Fatalf("route pattern not recorded:\n%s", grepLines(body, "http_route"))
	}
	if strings.Contains(body, `http_route="/api/profiles/abc/mcp"`) {
		t.Fatalf("raw path leaked into route label")
	}
	if !strings.Contains(body, "http_server_response_body_size_bytes_count{") {
		t.Errorf("response size not recorded")
	}
}

func TestLabelGuardCapsTools(t *testing.T) {
	ctx := context.Background()
	cfg := testConfig()
	cfg.MaxTools = 2
	p, err := Setup(ctx, cfg)
	if err != nil {
		t.Fatalf("setup: %v", err)
	}
	defer func() { _ = p.Shutdown(ctx) }()
	m := p.Metrics()
	for _, tool := range []string{"a", "b", "c"} {
		m.RecordToolCall(ctx, "srv", tool, SurfaceTask, "", OutcomeSuccess, nil)
	}
	body := scrape(t, p)
	if !strings.Contains(body, `mcp_relay_tool_name="_other"`) {
		t.Fatalf("expected _other for over-cap tool")
	}
	if !strings.Contains(body, "mcp_relay_metrics_labels_saturated_total") {
		t.Fatalf("expected saturation counter")
	}
}

func TestDisabledProviderIsSafe(t *testing.T) {
	p := NewDisabled()
	if p.Enabled() {
		t.Fatal("disabled provider reports enabled")
	}
	if p.Handler() != nil {
		t.Fatal("disabled provider exposes a handler")
	}
	m := p.Metrics()
	m.RecordToolCall(context.Background(), "s", "t", SurfaceTask, "", OutcomeSuccess, nil)
	m.ObserveMCPServer(context.Background(), SurfaceTask, "tools/call", "t", "s", time.Second, nil)
}

func grepLines(body, needle string) string {
	var out []string
	for _, line := range strings.Split(body, "\n") {
		if strings.Contains(line, needle) {
			out = append(out, line)
		}
	}
	return strings.Join(out, "\n")
}
