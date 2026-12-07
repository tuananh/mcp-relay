package telemetry

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/otel/metric"
)

// RegisterPool exports pgxpool saturation metrics. Acquire wait time is a
// cumulative observable counter because pgx exposes the total wait duration,
// not per-acquire samples.
func (p *Provider) RegisterPool(pool *pgxpool.Pool) {
	if p == nil || pool == nil || !p.cfg.Enabled || p.cfg.Exporter == "none" {
		return
	}
	meter := p.meter

	connCount, err := meter.Int64ObservableGauge("db.client.connection.count",
		metric.WithDescription("Number of PostgreSQL connections by state."),
		metric.WithUnit("{connection}"))
	if err != nil {
		return
	}
	maxConns, err := meter.Int64ObservableGauge("db.client.connection.max",
		metric.WithDescription("Maximum number of PostgreSQL connections in the pool."),
		metric.WithUnit("{connection}"))
	if err != nil {
		return
	}
	waitTime, err := meter.Float64ObservableCounter("db.client.connection.wait_time",
		metric.WithDescription("Cumulative time spent waiting to acquire a PostgreSQL connection."),
		metric.WithUnit("s"))
	if err != nil {
		return
	}

	_, _ = meter.RegisterCallback(func(_ context.Context, o metric.Observer) error {
		stat := pool.Stat()
		o.ObserveInt64(connCount, int64(stat.IdleConns()),
			metric.WithAttributes(AttrConnectionState.String("idle")))
		o.ObserveInt64(connCount, int64(stat.AcquiredConns()),
			metric.WithAttributes(AttrConnectionState.String("used")))
		o.ObserveInt64(maxConns, int64(stat.MaxConns()))
		o.ObserveFloat64(waitTime, stat.AcquireDuration().Seconds())
		return nil
	}, connCount, maxConns, waitTime)
}
