// Package telemetry owns the process-wide OpenTelemetry meter provider and the
// metric contract described in docs/spec/metrics.md.
package telemetry

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp"
	otelprom "go.opentelemetry.io/otel/exporters/prometheus"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/metric/noop"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	semconv "go.opentelemetry.io/otel/semconv/v1.45.0"
)

const instrumentationScope = "mcp_relay"

// Config contains everything the telemetry package needs to build a provider.
type Config struct {
	Enabled         bool
	Exporter        string // prometheus, otlp, both, none
	Addr            string
	Path            string
	BearerToken     string
	CollectInterval time.Duration
	ToolLabels      bool
	MaxServers      int
	MaxTools        int

	ServiceName    string
	ServiceVersion string
	ServiceCommit  string
	Environment    string

	OTLPEndpoint   string
	OTLPProtocol   string
	ExportInterval time.Duration
}

// Provider owns the meter provider, the Prometheus handler and background
// collectors. Methods are safe on a disabled provider.
type Provider struct {
	cfg         Config
	meter       metric.Meter
	mp          metric.MeterProvider
	sdkMP       *sdkmetric.MeterProvider
	metrics     *Metrics
	promHandler http.Handler
}

var (
	defaultMu sync.RWMutex
	defaultP  *Provider

	disabledOnce sync.Once
	disabledP    *Provider
)

// NewDisabled builds a provider that discards all telemetry.
func NewDisabled() *Provider {
	meter := noop.NewMeterProvider().Meter(instrumentationScope)
	return &Provider{
		meter:   meter,
		mp:      noop.NewMeterProvider(),
		metrics: newMetrics(meter, false, 0, 0),
	}
}

// Setup builds a provider and starts the runtime instrumentation.
func Setup(ctx context.Context, cfg Config) (*Provider, error) {
	if cfg.ServiceName == "" {
		cfg.ServiceName = "mcp-relay"
	}
	if cfg.ServiceVersion == "" {
		cfg.ServiceVersion = "unknown"
	}
	if cfg.ExportInterval <= 0 {
		cfg.ExportInterval = 60 * time.Second
	}
	if cfg.Addr == "" {
		cfg.Addr = "127.0.0.1:9464"
	}
	if cfg.Path == "" {
		cfg.Path = "/metrics"
	}
	if !cfg.Enabled || cfg.Exporter == "" || cfg.Exporter == "none" {
		return NewDisabled(), nil
	}

	res, err := resource.Merge(resource.Default(), resource.NewWithAttributes(
		semconv.SchemaURL,
		semconv.ServiceName(cfg.ServiceName),
		semconv.ServiceVersion(cfg.ServiceVersion),
		semconv.DeploymentEnvironmentNameKey.String(cfg.Environment),
		attribute.String("service.commit", cfg.ServiceCommit),
	))
	if err != nil {
		return nil, fmt.Errorf("build telemetry resource: %w", err)
	}

	opts := []sdkmetric.Option{sdkmetric.WithResource(res)}
	var promHandler http.Handler

	if cfg.Exporter == "prometheus" || cfg.Exporter == "both" {
		registry := prometheus.NewRegistry()
		exp, err := otelprom.New(otelprom.WithRegisterer(registry))
		if err != nil {
			return nil, fmt.Errorf("build prometheus exporter: %w", err)
		}
		opts = append(opts, sdkmetric.WithReader(exp))
		promHandler = promhttp.HandlerFor(registry, promhttp.HandlerOpts{EnableOpenMetrics: true})
	}

	if cfg.Exporter == "otlp" || cfg.Exporter == "both" {
		var otlpOpts []otlpmetrichttp.Option
		if cfg.OTLPEndpoint != "" {
			otlpOpts = append(otlpOpts, otlpmetrichttp.WithEndpointURL(cfg.OTLPEndpoint))
		}
		exp, err := otlpmetrichttp.New(ctx, otlpOpts...)
		if err != nil {
			return nil, fmt.Errorf("build otlp metric exporter: %w", err)
		}
		opts = append(opts, sdkmetric.WithReader(
			sdkmetric.NewPeriodicReader(exp, sdkmetric.WithInterval(cfg.ExportInterval)),
		))
	}

	mp := sdkmetric.NewMeterProvider(opts...)
	p := &Provider{
		cfg:         cfg,
		mp:          mp,
		sdkMP:       mp,
		meter:       mp.Meter(instrumentationScope),
		metrics:     newMetrics(mp.Meter(instrumentationScope), cfg.ToolLabels, cfg.MaxServers, cfg.MaxTools),
		promHandler: promHandler,
	}

	if err := startRuntimeMetrics(mp, cfg); err != nil {
		_ = mp.Shutdown(ctx)
		return nil, err
	}
	return p, nil
}

// SetDefault installs the process-wide provider used by instrumentation call
// sites.
func SetDefault(p *Provider) {
	if p == nil {
		p = NewDisabled()
	}
	defaultMu.Lock()
	defaultP = p
	defaultMu.Unlock()
}

// Default returns the installed provider, or a disabled one.
func Default() *Provider {
	defaultMu.RLock()
	p := defaultP
	defaultMu.RUnlock()
	if p != nil {
		return p
	}
	disabledOnce.Do(func() { disabledP = NewDisabled() })
	return disabledP
}

// Enabled reports whether the provider is actively exporting metrics.
func (p *Provider) Enabled() bool {
	return p != nil && p.cfg.Enabled && p.sdkMP != nil
}

// Metrics returns the instrument set. It is never nil.
func (p *Provider) Metrics() *Metrics {
	if p == nil || p.metrics == nil {
		return Default().metrics
	}
	return p.metrics
}

// MeterProvider exposes the meter provider for library instrumentation.
func (p *Provider) MeterProvider() metric.MeterProvider {
	if p == nil || p.mp == nil {
		return noop.NewMeterProvider()
	}
	return p.mp
}

// Handler returns the Prometheus scrape handler, or nil when Prometheus export
// is not enabled.
func (p *Provider) Handler() http.Handler {
	if p == nil || p.promHandler == nil {
		return nil
	}
	if p.cfg.BearerToken == "" {
		return p.promHandler
	}
	token := p.cfg.BearerToken
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		provided := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if provided == "" || !constantTimeEqual(provided, token) {
			w.Header().Set("WWW-Authenticate", `Bearer realm="metrics"`)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		p.promHandler.ServeHTTP(w, r)
	})
}

// Path returns the configured scrape path.
func (p *Provider) Path() string {
	if p == nil || p.cfg.Path == "" {
		return "/metrics"
	}
	return p.cfg.Path
}

// Addr returns the configured admin listen address.
func (p *Provider) Addr() string {
	if p == nil {
		return ""
	}
	return p.cfg.Addr
}

// Shutdown flushes and stops the provider.
func (p *Provider) Shutdown(ctx context.Context) error {
	if p == nil || p.sdkMP == nil {
		return nil
	}
	return p.sdkMP.Shutdown(ctx)
}

// WrapClient instruments an HTTP client for the given dependency.
func WrapClient(c *http.Client, dependency string) *http.Client {
	if c == nil {
		c = &http.Client{}
	}
	if _, ok := c.Transport.(*depTransport); ok {
		return c
	}
	c.Transport = &depTransport{dependency: dependency, base: c.Transport}
	return c
}

type depTransport struct {
	dependency string
	base       http.RoundTripper
}

func (t *depTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	base := t.base
	if base == nil {
		base = http.DefaultTransport
	}
	start := time.Now()
	res, err := base.RoundTrip(req)
	m := Default().Metrics()

	attrs := []attribute.KeyValue{
		AttrHTTPMethod.String(req.Method),
		AttrDependency.String(t.dependency),
	}
	if req.URL != nil {
		attrs = append(attrs, AttrServerAddress.String(req.URL.Hostname()))
		if port, perr := strconv.Atoi(req.URL.Port()); perr == nil {
			attrs = append(attrs, AttrServerPort.Int(port))
		}
	}
	status := 0
	if res != nil {
		status = res.StatusCode
		attrs = append(attrs, AttrHTTPStatusCode.Int(status))
	}
	if err != nil {
		attrs = append(attrs, AttrErrorType.String(ErrorType(err)))
	} else if status >= 400 {
		attrs = append(attrs, AttrErrorType.String(strconv.Itoa(status)))
	}
	m.HTTPClientDuration.Record(req.Context(), time.Since(start).Seconds(), metric.WithAttributes(attrs...))
	return res, err
}

// Middleware records inbound HTTP metrics using the chi route pattern.
func (p *Provider) Middleware() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if p == nil || p.metrics == nil || !p.Enabled() {
			return next
		}
		m := p.metrics
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			rw := &responseWriter{ResponseWriter: w}
			if r.Body != nil {
				r.Body = &countingBody{ReadCloser: r.Body, n: &rw.read}
			}
			activeAttrs := metric.WithAttributes(AttrHTTPMethod.String(r.Method))
			m.HTTPServerActiveRequests.Add(r.Context(), 1, activeAttrs)

			defer func() {
				rec := recover()
				// chi resolves the route pattern inside the next handler, so it
				// is only available once ServeHTTP returns.
				route := routePattern(r)
				baseAttrs := []attribute.KeyValue{
					AttrHTTPMethod.String(r.Method),
					AttrHTTPRoute.String(route),
				}
				status := rw.status
				if status == 0 {
					status = http.StatusOK
				}
				if rec != nil {
					status = http.StatusInternalServerError
					m.Panics.Add(context.Background(), 1, metric.WithAttributes(baseAttrs...))
				}
				attrs := append(append([]attribute.KeyValue{}, baseAttrs...),
					AttrHTTPStatusCode.Int(status),
					AttrHTTPProtocolVersion.String(protocolVersion(r.Proto)),
				)
				if rw.err != "" {
					attrs = append(attrs, AttrErrorType.String(rw.err))
				}
				m.HTTPServerActiveRequests.Add(context.Background(), -1, activeAttrs)
				m.HTTPServerDuration.Record(context.Background(), time.Since(start).Seconds(), metric.WithAttributes(attrs...))
				m.HTTPServerRequestBodySize.Record(context.Background(), rw.read, metric.WithAttributes(baseAttrs...))
				m.HTTPServerResponseBodySize.Record(context.Background(), rw.written, metric.WithAttributes(baseAttrs...))
				if rec != nil {
					panic(rec)
				}
			}()
			next.ServeHTTP(rw, r)
		})
	}
}

func routePattern(r *http.Request) string {
	if r == nil {
		return "unmatched"
	}
	if rctx := chi.RouteContext(r.Context()); rctx != nil {
		if pattern := rctx.RoutePattern(); pattern != "" {
			return pattern
		}
	}
	return "unmatched"
}

func protocolVersion(proto string) string {
	return strings.TrimPrefix(proto, "HTTP/")
}

type responseWriter struct {
	http.ResponseWriter
	status  int
	written int64
	read    int64
	err     string
}

func (w *responseWriter) WriteHeader(code int) {
	if w.status == 0 {
		w.status = code
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *responseWriter) Write(b []byte) (int, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	n, err := w.ResponseWriter.Write(b)
	w.written += int64(n)
	return n, err
}

func (w *responseWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

func (w *responseWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

// ReadFrom preserves io.Copy fast paths (for example static file serving).
func (w *responseWriter) ReadFrom(r io.Reader) (int64, error) {
	if w.status == 0 {
		w.status = http.StatusOK
	}
	if rf, ok := w.ResponseWriter.(io.ReaderFrom); ok {
		n, err := rf.ReadFrom(r)
		w.written += n
		return n, err
	}
	n, err := io.Copy(w.ResponseWriter, r)
	w.written += n
	return n, err
}

var _ http.Flusher = (*responseWriter)(nil)

type countingBody struct {
	io.ReadCloser
	n *int64
}

func (b *countingBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	*b.n += int64(n)
	return n, err
}

func constantTimeEqual(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	var diff byte
	for i := 0; i < len(a); i++ {
		diff |= a[i] ^ b[i]
	}
	return diff == 0
}

// ErrorType classifies an error into a low-cardinality error.type value.
func ErrorType(err error) string {
	if err == nil {
		return ""
	}
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "canceled"
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "timeout"
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return "dns_error"
	}
	var opErr *net.OpError
	if errors.As(err, &opErr) {
		msg := strings.ToLower(opErr.Error())
		if strings.Contains(msg, "connection refused") {
			return "connection_refused"
		}
		return "network_error"
	}
	msg := strings.ToLower(err.Error())
	switch {
	case strings.Contains(msg, "connection refused"):
		return "connection_refused"
	case strings.Contains(msg, "no such host"):
		return "dns_error"
	case strings.Contains(msg, "401"), strings.Contains(msg, "unauthorized"), strings.Contains(msg, "invalid or expired"):
		return "auth_failed"
	case strings.Contains(msg, "429"), strings.Contains(msg, "rate limit"):
		return "rate_limited"
	case strings.Contains(msg, "timeout"), strings.Contains(msg, "deadline"):
		return "timeout"
	}
	return "_OTHER"
}
