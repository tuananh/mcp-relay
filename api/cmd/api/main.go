// Command api runs the MCP Relay Go API server.
package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/joho/godotenv"

	"mcp-relay/api/internal/app"
	"mcp-relay/api/internal/config"
	"mcp-relay/api/internal/database"
	"mcp-relay/api/internal/logging"
	"mcp-relay/api/internal/telemetry"
)

func main() {
	// Match `node --env-file-if-exists .env`.
	_ = godotenv.Load()

	cfg, err := config.Load()
	if err != nil {
		// Match the original's fail-fast output.
		os.Stderr.WriteString("❌ Invalid environment variables:\n" + err.Error() + "\n")
		os.Exit(1)
	}
	log := logging.New(cfg.LogLevel, cfg.IsDevelopment())

	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	tel, err := telemetry.Setup(ctx, telemetry.Config{
		Enabled:         cfg.MetricsEnabled,
		Exporter:        cfg.MetricsExporter,
		Addr:            cfg.MetricsAddr,
		Path:            cfg.MetricsPath,
		BearerToken:     cfg.MetricsBearerToken,
		CollectInterval: cfg.MetricsCollectInterval,
		ToolLabels:      cfg.MetricsToolLabels,
		MaxServers:      cfg.MetricsMaxServers,
		MaxTools:        cfg.MetricsMaxTools,
		ServiceName:     cfg.OTELServiceName,
		ServiceVersion:  cfg.GitCommit,
		ServiceCommit:   cfg.GitCommit,
		Environment:     cfg.NodeEnv,
		OTLPEndpoint:    cfg.OTELExporterEndpoint,
		OTLPProtocol:    cfg.OTELExporterProtocol,
		ExportInterval:  cfg.OTELMetricExportInterval,
	})
	if err != nil {
		log.Warn("metrics initialization failed; continuing without metrics", "error", err)
		tel = telemetry.NewDisabled()
	}
	telemetry.SetDefault(tel)
	defer func() {
		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer shutdownCancel()
		if err := tel.Shutdown(shutdownCtx); err != nil {
			log.Warn("metrics shutdown failed", "error", err)
		}
	}()

	var dbOpts []database.Option
	if tel.Enabled() {
		dbOpts = append(dbOpts, database.WithMeterProvider(tel.MeterProvider()))
	}
	db, err := database.Open(ctx, cfg.DatabaseURL, dbOpts...)
	if err != nil {
		log.Error("failed to connect to database", "error", err)
		os.Exit(1)
	}
	defer db.Close()

	log.Info("running database migrations...")
	if _, err := database.Migrate(ctx, db, log); err != nil {
		log.Error("migration failed", "error", err)
		os.Exit(1)
	}
	if err := db.Ping(ctx); err != nil {
		log.Error("database connection failed", "error", err)
		os.Exit(1)
	}
	log.Info("database connection established")

	a, err := app.New(ctx, cfg, db, log)
	if err != nil {
		log.Error("failed to build app", "error", err)
		os.Exit(1)
	}
	if a.Runner != nil {
		a.Runner.Start(ctx)
		defer a.Runner.Stop()
	}

	srv := &http.Server{
		Addr:              cfg.Host + ":" + itoa(cfg.Port),
		Handler:           a.Handler(),
		ReadHeaderTimeout: 30 * time.Second,
	}

	var metricsSrv *http.Server
	if handler := tel.Handler(); handler != nil {
		mux := http.NewServeMux()
		mux.Handle(tel.Path(), handler)
		metricsSrv = &http.Server{
			Addr:              tel.Addr(),
			Handler:           mux,
			ReadHeaderTimeout: 10 * time.Second,
		}
		go func() {
			log.Info("metrics server running", "addr", tel.Addr(), "path", tel.Path())
			if err := metricsSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
				log.Error("metrics server error", "error", err)
			}
		}()
	}

	go func() {
		log.Info("server running", "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("server error", "error", err)
			cancel()
		}
	}()

	<-ctx.Done()
	log.Info("shutting down gracefully")
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer shutdownCancel()
	_ = srv.Shutdown(shutdownCtx)
	if metricsSrv != nil {
		_ = metricsSrv.Shutdown(shutdownCtx)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	neg := n < 0
	if neg {
		n = -n
	}
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
