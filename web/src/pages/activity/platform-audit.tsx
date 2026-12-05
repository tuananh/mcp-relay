import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Activity, ChevronDown, ChevronUp, Clock, Filter, Layers, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import type {
  AuditEventsResponse,
  AuditLogEntry,
  AuditLogsResponse,
  AuditStatsResponse,
} from "@/components/admin/types";
import { AUDIT_EVENT_VALUES, auditDetailPreview, auditEventLabel } from "@/components/admin/audit";
import { StatCard } from "@/components/admin/stat-card";
import { Pagination } from "@/components/admin/pagination";
import {
  EmptyState,
  ErrorAlert,
  LoadingState,
  PageContainer,
  PageHeader,
} from "@/components/common/page-header";
import { Badge } from "@radix-ui/themes";
import { Button } from "@radix-ui/themes";
import { Box, Card, Flex, Heading } from "@radix-ui/themes";
import { TextField } from "@radix-ui/themes";
import { Select } from "@radix-ui/themes";
import { Table } from "@radix-ui/themes";

type SortField = "timestamp" | "event" | "user_email";

export default function ActivityPlatformAuditPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const userIdFilter = searchParams.get("user_id") ?? "";

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [stats, setStats] = useState<AuditStatsResponse | null>(null);
  const [eventOptions, setEventOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState("all");
  const [emailFilter, setEmailFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [total, setTotal] = useState(0);
  const [queryVersion, setQueryVersion] = useState(0);
  const [sortField, setSortField] = useState<SortField>("timestamp");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query: Record<string, string | number> = {
        limit: pageSize,
        offset: (page - 1) * pageSize,
      };
      if (eventFilter !== "all") query.event = eventFilter;
      if (userIdFilter) query.user_id = userIdFilter;
      if (startDate) query.start_date = new Date(startDate).toISOString();
      if (endDate) query.end_date = new Date(endDate).toISOString();
      const data = await api.get<AuditLogsResponse>("/api/admin/audit-logs", query);
      setLogs(data.logs ?? []);
      setTotal(data.pagination?.total ?? data.logs?.length ?? 0);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to fetch audit logs");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, eventFilter, userIdFilter, startDate, endDate]);

  useEffect(() => {
    void loadLogs();
    // Filters are applied explicitly through queryVersion / page changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, queryVersion]);

  useEffect(() => {
    api
      .get<AuditStatsResponse>("/api/admin/audit-logs/stats")
      .then((data) => setStats(data))
      .catch(() => setStats(null));
    api
      .get<AuditEventsResponse>("/api/admin/audit-logs/events")
      .then((data) => setEventOptions((data.events ?? []).map((option) => option.event)))
      .catch(() => setEventOptions([]));
  }, []);

  const allEventValues = useMemo(() => {
    const values = new Set(AUDIT_EVENT_VALUES);
    eventOptions.forEach((event) => values.add(event));
    return Array.from(values);
  }, [eventOptions]);

  const visibleLogs = useMemo(() => {
    const query = emailFilter.trim().toLowerCase();
    const filtered = query
      ? logs.filter((log) => (log.user_email ?? "").toLowerCase().includes(query))
      : logs;
    return [...filtered].sort((left, right) => {
      let result = 0;
      if (sortField === "timestamp") {
        result = new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime();
      } else {
        result = String(left[sortField] ?? "")
          .toLowerCase()
          .localeCompare(String(right[sortField] ?? "").toLowerCase());
      }
      return sortDirection === "asc" ? result : -result;
    });
  }, [logs, emailFilter, sortField, sortDirection]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
  };

  const applyFilters = () => {
    if (page !== 1) setPage(1);
    setQueryVersion((version) => version + 1);
  };

  const clearFilters = () => {
    setEventFilter("all");
    setEmailFilter("");
    setStartDate("");
    setEndDate("");
    if (page !== 1) setPage(1);
    setQueryVersion((version) => version + 1);
  };

  const SortHeader = ({ label, field }: { label: string; field: SortField }) => (
    <Table.ColumnHeaderCell
      className="hover:bg-muted/50 cursor-pointer"
      onClick={() => toggleSort(field)}
    >
      <div className="flex items-center gap-1">
        {label}
        {sortField === field ? (
          sortDirection === "asc" ? (
            <ChevronUp className="size-3" />
          ) : (
            <ChevronDown className="size-3" />
          )
        ) : null}
      </div>
    </Table.ColumnHeaderCell>
  );

  return (
    <PageContainer>
      <PageHeader
        title="Platform Audit"
        description="Track all user and system activity across the platform"
        actions={
          <Button variant="outline" onClick={() => void loadLogs()} disabled={loading}>
            <RefreshCw className="size-4" />
            Refresh
          </Button>
        }
      />

      {error ? <ErrorAlert message={error} onRetry={() => void loadLogs()} /> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Total Events" value={stats?.summary.total_events ?? 0} icon={Activity} />
        <StatCard label="Last 24 Hours" value={stats?.summary.recent_events ?? 0} icon={Clock} />
        <StatCard label="Event Types" value={stats?.event_stats.length ?? 0} icon={Layers} />
      </div>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3" className="flex items-center gap-2 text-base">
            <Filter className="size-4" />
            Filters
          </Heading>
        </Flex>
        <Box className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <label htmlFor="event-filter">Event Type</label>
              <Select.Root value={eventFilter} onValueChange={setEventFilter}>
                <Select.Trigger id="event-filter" aria-label="Event Type" className="h-8" />
                <Select.Content>
                  <Select.Item value="all">All events</Select.Item>
                  {allEventValues.map((event) => (
                    <Select.Item key={event} value={event}>
                      {auditEventLabel(event)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </div>
            <div className="space-y-2">
              <label htmlFor="email-filter">User Email</label>
              <TextField.Root
                id="email-filter"
                aria-label="User Email"
                className="h-8"
                placeholder="Search by email..."
                value={emailFilter}
                onChange={(event) => setEmailFilter(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="start-date">Start Date</label>
              <TextField.Root
                id="start-date"
                aria-label="Start Date"
                className="h-8"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="end-date">End Date</label>
              <TextField.Root
                id="end-date"
                aria-label="End Date"
                className="h-8"
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <Button variant="outline" size="1" onClick={clearFilters}>
                Clear Filters
              </Button>
              <Button size="1" onClick={applyFilters}>
                Apply Filters
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground text-sm">Show:</span>
              <Select.Root
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value));
                  setPage(1);
                  setQueryVersion((version) => version + 1);
                }}
              >
                <Select.Trigger aria-label="Events per page" className="h-8 w-20" />
                <Select.Content>
                  <Select.Item value="50">50</Select.Item>
                  <Select.Item value="100">100</Select.Item>
                  <Select.Item value="250">250</Select.Item>
                </Select.Content>
              </Select.Root>
              <span className="text-muted-foreground text-sm">per page</span>
            </div>
          </div>
        </Box>
      </Card>

      {loading && logs.length === 0 ? (
        <LoadingState label="Loading audit logs..." />
      ) : (
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Heading as="h3" size="3">
              Audit Logs
            </Heading>
          </Flex>
          <Box>
            {visibleLogs.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No audit logs found"
                description="No activity matches the current filters."
              />
            ) : (
              <>
                <Table.Root>
                  <Table.Header>
                    <Table.Row>
                      <SortHeader label="Timestamp" field="timestamp" />
                      <SortHeader label="Event" field="event" />
                      <SortHeader label="User" field="user_email" />
                      <Table.ColumnHeaderCell>Details</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {visibleLogs.map((log) => (
                      <Table.Row
                        key={log.id}
                        className="cursor-pointer"
                        onClick={() => navigate(`/admin/audit-logs/${log.id}`)}
                      >
                        <Table.Cell>
                          <Link
                            to={`/admin/audit-logs/${log.id}`}
                            onClick={(event) => event.stopPropagation()}
                            className="block"
                          >
                            <span>{new Date(log.timestamp).toLocaleDateString()}</span>
                            <span className="text-muted-foreground block text-xs">
                              {new Date(log.timestamp).toLocaleTimeString()}
                            </span>
                          </Link>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge variant="outline">{auditEventLabel(log.event)}</Badge>
                        </Table.Cell>
                        <Table.Cell className="font-mono text-sm">{log.user_email}</Table.Cell>
                        <Table.Cell>{auditDetailPreview(log.details)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  onPageChange={(nextPage) => setPage(nextPage)}
                />
              </>
            )}
          </Box>
        </Card>
      )}
    </PageContainer>
  );
}
