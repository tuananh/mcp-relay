package telemetry

import (
	"context"
	"os"
	"runtime"
	rmetrics "runtime/metrics"
	"strconv"
	"strings"

	runtimeinstrumentation "go.opentelemetry.io/contrib/instrumentation/runtime"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

// startRuntimeMetrics installs the Go runtime instrumentation plus the process
// metrics that the runtime package does not expose.
func startRuntimeMetrics(mp metric.MeterProvider, cfg Config) error {
	if err := runtimeinstrumentation.Start(runtimeinstrumentation.WithMeterProvider(mp)); err != nil {
		return err
	}
	meter := mp.Meter(instrumentationScope)

	info, err := meter.Int64Gauge("mcp_relay.build_info",
		metric.WithDescription("Build information for the running API process."))
	if err != nil {
		return err
	}
	info.Record(context.Background(), 1, metric.WithAttributes(
		AttrBuildVersion.String(cfg.ServiceVersion),
		AttrBuildCommit.String(cfg.ServiceCommit),
		AttrBuildGoVersion.String(runtime.Version()),
		AttrBuildEnvironment.String(cfg.Environment),
	))

	cpu, err := meter.Float64ObservableCounter("process.cpu.time",
		metric.WithDescription("CPU time consumed by the process."),
		metric.WithUnit("s"))
	if err != nil {
		return err
	}
	_, err = meter.RegisterCallback(func(_ context.Context, o metric.Observer) error {
		samples := []rmetrics.Sample{{Name: "/cpu/classes/user:cpu-seconds"}}
		rmetrics.Read(samples)
		if samples[0].Value.Kind() == rmetrics.KindFloat64 {
			o.ObserveFloat64(cpu, samples[0].Value.Float64(),
				metric.WithAttributes(attribute.String("cpu.mode", "user")))
		}
		return nil
	}, cpu)
	if err != nil {
		return err
	}

	if runtime.GOOS != "linux" {
		return nil
	}
	return startLinuxProcessMetrics(meter)
}

func startLinuxProcessMetrics(meter metric.Meter) error {
	rss, err := meter.Int64ObservableGauge("process.memory.usage",
		metric.WithDescription("Resident set size of the process."),
		metric.WithUnit("By"))
	if err != nil {
		return err
	}
	fds, err := meter.Int64ObservableGauge("process.open_file_descriptors",
		metric.WithDescription("Number of open file descriptors."),
		metric.WithUnit("{fd}"))
	if err != nil {
		return err
	}
	_, err = meter.RegisterCallback(func(_ context.Context, o metric.Observer) error {
		if v, ok := readRSSBytes(); ok {
			o.ObserveInt64(rss, v)
		}
		if v, ok := readOpenFDs(); ok {
			o.ObserveInt64(fds, v)
		}
		return nil
	}, rss, fds)
	return err
}

func readRSSBytes() (int64, bool) {
	raw, err := os.ReadFile("/proc/self/statm")
	if err != nil {
		return 0, false
	}
	fields := strings.Fields(string(raw))
	if len(fields) < 2 {
		return 0, false
	}
	pages, err := strconv.ParseInt(fields[1], 10, 64)
	if err != nil {
		return 0, false
	}
	return pages * int64(os.Getpagesize()), true
}

func readOpenFDs() (int64, bool) {
	entries, err := os.ReadDir("/proc/self/fd")
	if err != nil {
		return 0, false
	}
	return int64(len(entries)), true
}
