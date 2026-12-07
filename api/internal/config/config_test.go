package config

import (
	"strings"
	"testing"
)

func setRequired(t *testing.T) {
	t.Helper()
	t.Setenv("SESSION_SECRET", strings.Repeat("a", 32))
	t.Setenv("OIDC_ISSUER_URL", "http://127.0.0.1:5556/dex")
	t.Setenv("OIDC_CLIENT_ID", "test-client")
	t.Setenv("OIDC_CLIENT_SECRET", "test-secret")
}

func TestLoadMetricsDefaults(t *testing.T) {
	setRequired(t)
	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if !cfg.MetricsEnabled {
		t.Error("METRICS_ENABLED default should be true")
	}
	if cfg.MetricsExporter != "prometheus" {
		t.Errorf("exporter = %q", cfg.MetricsExporter)
	}
	if cfg.MetricsAddr != "127.0.0.1:9464" {
		t.Errorf("addr = %q", cfg.MetricsAddr)
	}
	if cfg.MetricsPath != "/metrics" {
		t.Errorf("path = %q", cfg.MetricsPath)
	}
	if !cfg.MetricsToolLabels {
		t.Error("tool labels should default to on")
	}
	if cfg.MetricsMaxServers != 500 || cfg.MetricsMaxTools != 2000 {
		t.Errorf("caps = %d/%d", cfg.MetricsMaxServers, cfg.MetricsMaxTools)
	}
	if cfg.OTELServiceName != "mcp-relay" {
		t.Errorf("service name = %q", cfg.OTELServiceName)
	}
	if !cfg.TaskToolSearch {
		t.Error("TASK_TOOL_SEARCH should default to true")
	}
}

func TestLoadTaskToolSearchCanBeDisabled(t *testing.T) {
	setRequired(t)
	t.Setenv("TASK_TOOL_SEARCH", "false")
	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.TaskToolSearch {
		t.Error("TASK_TOOL_SEARCH=false should disable deferred loading")
	}
}

func TestLoadMetricsInTestEnvironment(t *testing.T) {
	setRequired(t)
	t.Setenv("NODE_ENV", "test")
	cfg, err := Load()
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if cfg.MetricsEnabled {
		t.Error("metrics must be disabled when NODE_ENV=test")
	}
}

func TestLoadRejectsInvalidMetricsConfig(t *testing.T) {
	cases := []struct {
		name string
		env  map[string]string
		want string
	}{
		{"exporter", map[string]string{"METRICS_EXPORTER": "datadog"}, "METRICS_EXPORTER"},
		{"addr", map[string]string{"METRICS_ADDR": "not-an-addr"}, "METRICS_ADDR"},
		{"path", map[string]string{"METRICS_PATH": "metrics"}, "METRICS_PATH"},
		{"interval", map[string]string{"METRICS_COLLECT_INTERVAL": "soon"}, "METRICS_COLLECT_INTERVAL"},
		{"cap", map[string]string{"METRICS_MAX_TOOLS": "0"}, "METRICS_MAX_TOOLS"},
		{"protocol", map[string]string{"OTEL_EXPORTER_OTLP_PROTOCOL": "grpc"}, "OTEL_EXPORTER_OTLP_PROTOCOL"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			setRequired(t)
			for k, v := range tc.env {
				t.Setenv(k, v)
			}
			if _, err := Load(); err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("Load error = %v, want %s", err, tc.want)
			}
		})
	}
}
