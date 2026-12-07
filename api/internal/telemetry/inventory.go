package telemetry

import (
	"context"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"go.opentelemetry.io/otel/metric"
)

// Queryer is the subset of the database wrapper used by the inventory
// collector.
type Queryer interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

type inventorySnapshot struct {
	servers       map[string]int64
	installations map[installationKey]int64
	serverTools   map[string]int64
	profiles      map[string]int64
	users         int64
	apiKeys       int64
	oauthClients  int64
}

type installationKey struct {
	status   string
	authType string
}

// StartInventory starts the background collector that keeps the registry and
// inventory gauges fresh. A slow database therefore never blocks a scrape.
func (p *Provider) StartInventory(ctx context.Context, q Queryer, interval time.Duration, log *slog.Logger) {
	if p == nil || q == nil || !p.cfg.Enabled || p.cfg.Exporter == "none" {
		return
	}
	if interval <= 0 {
		interval = 60 * time.Second
	}
	m := p.metrics
	var state atomic.Pointer[inventorySnapshot]

	register := func(fn func(ctx context.Context, o metric.Observer, snap *inventorySnapshot)) {
		_, err := p.meter.RegisterCallback(func(ctx context.Context, o metric.Observer) error {
			snap := state.Load()
			if snap == nil {
				return nil
			}
			fn(ctx, o, snap)
			return nil
		}, m.RegistryServers, m.RegistryInstallations, m.RegistryServerTools,
			m.Profiles, m.Users, m.APIKeys, m.OAuthClients)
		if err != nil && log != nil {
			log.Warn("failed to register inventory metrics", "error", err)
		}
	}

	register(func(_ context.Context, o metric.Observer, snap *inventorySnapshot) {
		for status, n := range snap.servers {
			o.ObserveInt64(m.RegistryServers, n, metric.WithAttributes(AttrServerStatus.String(status)))
		}
		for key, n := range snap.installations {
			o.ObserveInt64(m.RegistryInstallations, n, metric.WithAttributes(
				AttrInstallationStatus.String(key.status),
				AttrAuthType.String(key.authType),
			))
		}
		for name, n := range snap.serverTools {
			o.ObserveInt64(m.RegistryServerTools, n,
				metric.WithAttributes(AttrServerName.String(m.ServerLabel(context.Background(), name))))
		}
		for visibility, n := range snap.profiles {
			o.ObserveInt64(m.Profiles, n, metric.WithAttributes(AttrProfileVisibility.String(visibility)))
		}
		o.ObserveInt64(m.Users, snap.users)
		o.ObserveInt64(m.APIKeys, snap.apiKeys)
		o.ObserveInt64(m.OAuthClients, snap.oauthClients)
	})

	refresh := func() {
		snap := &inventorySnapshot{
			servers:       map[string]int64{},
			installations: map[installationKey]int64{},
			serverTools:   map[string]int64{},
			profiles:      map[string]int64{},
		}
		if err := collectInventory(ctx, q, snap); err != nil {
			if log != nil {
				log.Warn("inventory metrics refresh failed", "error", err)
			}
			return
		}
		state.Store(snap)
	}

	go func() {
		refresh()
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				refresh()
			}
		}
	}()
}

func collectInventory(ctx context.Context, q Queryer, snap *inventorySnapshot) error {
	if err := queryCounts(ctx, q,
		`SELECT status, count(*) FROM mcp_servers GROUP BY status`,
		snap.servers); err != nil {
		return err
	}
	rows, err := q.Query(ctx, `
		SELECT ps.status::text, ms.auth_type, count(*)
		  FROM profile_servers ps
		  JOIN mcp_servers ms ON ms.id = ps.server_id
		 GROUP BY 1, 2`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var status, authType string
		var n int64
		if err := rows.Scan(&status, &authType, &n); err != nil {
			rows.Close()
			return err
		}
		snap.installations[installationKey{status: status, authType: authType}] = n
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	rows, err = q.Query(ctx, `
		SELECT name, COALESCE(jsonb_array_length(tools_metadata->'tools'), 0)
		  FROM mcp_servers
		 WHERE status = 'published'`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var name string
		var n int64
		if err := rows.Scan(&name, &n); err != nil {
			rows.Close()
			return err
		}
		snap.serverTools[name] = n
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	rows, err = q.Query(ctx, `SELECT is_public, count(*) FROM profiles GROUP BY is_public`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var public bool
		var n int64
		if err := rows.Scan(&public, &n); err != nil {
			rows.Close()
			return err
		}
		visibility := "private"
		if public {
			visibility = "public"
		}
		snap.profiles[visibility] = n
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	scalars := []struct {
		sql string
		dst *int64
	}{
		{`SELECT count(*) FROM users`, &snap.users},
		{`SELECT count(*) FROM api_keys WHERE expires_at IS NULL OR expires_at > NOW()`, &snap.apiKeys},
		{`SELECT count(*) FROM oauth_clients`, &snap.oauthClients},
	}
	for _, s := range scalars {
		rows, err := q.Query(ctx, s.sql)
		if err != nil {
			return err
		}
		for rows.Next() {
			if err := rows.Scan(s.dst); err != nil {
				rows.Close()
				return err
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
	}
	return nil
}

func queryCounts(ctx context.Context, q Queryer, sql string, dst map[string]int64) error {
	rows, err := q.Query(ctx, sql)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		var n int64
		if err := rows.Scan(&key, &n); err != nil {
			return err
		}
		dst[key] = n
	}
	return rows.Err()
}
