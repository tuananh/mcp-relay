import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Clock,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Pencil,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Trash2,
  TriangleAlert,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { api } from "@/lib/api";
import { parseError } from "@/lib/utils";
import { LoadingState, PageContainer, PageHeader } from "@/components/common/page-header";
import { ServerLogo, serverLogoUrl } from "@/components/servers/server-logo";
import { CAPABILITIES, useRBAC } from "@/contexts/rbac";
import type { RegistryServer } from "@/components/servers/types";
import { ConfigDiff } from "@/components/servers/config-diff";
import type { ToolMetadata } from "@/lib/types";
import {
  Badge,
  Box,
  Button,
  Card,
  Dialog,
  Flex,
  Heading,
  IconButton,
  Text,
} from "@radix-ui/themes";

function statusBadgeClass(status: string): string {
  switch (status) {
    case "published":
      return "border-transparent bg-green-100 text-green-800";
    case "pending":
      return "border-transparent bg-yellow-100 text-yellow-800";
    case "rejected":
      return "border-transparent bg-red-100 text-red-800";
    default:
      return "border-transparent bg-gray-100 text-gray-800";
  }
}

function authLabel(authType: string): { label: string; icon: LucideIcon } {
  if (authType === "oauth") return { label: "OAuth", icon: Shield };
  if (authType === "apikey") return { label: "API Key", icon: KeyRound };
  return { label: "None", icon: Globe };
}

function formatLongDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function RegistryDetailPage() {
  const { serverId = "" } = useParams<{ serverId: string }>();
  const navigate = useNavigate();
  const { hasCapability } = useRBAC();
  const [server, setServer] = useState<RegistryServer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tools, setTools] = useState<ToolMetadata[]>([]);
  const [toolsLoading, setToolsLoading] = useState(false);
  const [toolsError, setToolsError] = useState("");

  const canDelete = hasCapability(CAPABILITIES.MANAGE_REGISTRY);

  const loadServer = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await api.get<{ server: RegistryServer }>(`/api/mcp/servers/${serverId}`);
      setServer(response.server);
      setTools(response.server.allowed_tools ?? []);
    } catch (err) {
      setError(parseError(err) || "Server not found");
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void loadServer();
  }, [loadServer]);

  async function refreshTools() {
    setToolsLoading(true);
    setToolsError("");
    try {
      const response = await api.post<{ tools?: ToolMetadata[] }>(
        `/api/mcp/servers/${serverId}/tools/refresh`,
      );
      if (Array.isArray(response.tools)) setTools(response.tools);
    } catch (err) {
      setToolsError(parseError(err) || "Failed to refresh tools");
    } finally {
      setToolsLoading(false);
    }
  }

  async function deleteServer() {
    setDeleting(true);
    try {
      await api.del(`/api/mcp/servers/${serverId}`);
      navigate("/admin/server-registry/manage");
    } catch (err) {
      setError(parseError(err) || "Failed to delete server");
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <PageContainer>
        <LoadingState label="Loading server details..." />
      </PageContainer>
    );
  }

  if (!server) {
    return (
      <PageContainer>
        <PageHeader title="Server Details" />
        <div
          role="alert"
          className="bg-destructive/15 border-destructive/20 text-destructive flex items-center gap-2 rounded-md border p-4 text-sm"
        >
          <TriangleAlert className="size-4" />
          {error || "Server not found"}
        </div>
        <Button variant="outline" asChild className="w-fit">
          <Link to="/admin/server-registry/manage">Back to Servers</Link>
        </Button>
      </PageContainer>
    );
  }

  const auth = authLabel(server.auth_type);
  const AuthIcon = auth.icon;
  const config = server.auth_config ?? {};
  const enabledTools = tools.filter((tool) => tool.enabled !== false).length;

  return (
    <PageContainer>
      <PageHeader
        title={server.name}
        description="Server details and configuration"
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to={`/mcp-servers/register?edit=${server.id}`}>
                <Pencil />
                Edit
              </Link>
            </Button>
            {canDelete ? (
              <Button color="red" onClick={() => setDeleteOpen(true)}>
                <Trash2 />
                Delete Server
              </Button>
            ) : null}
          </>
        }
      />

      {error ? (
        <div
          role="alert"
          className="bg-destructive/15 border-destructive/20 text-destructive flex items-center gap-2 rounded-md border p-4 text-sm"
        >
          <TriangleAlert className="size-4" />
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card variant="classic" size="2">
            <Flex direction="column" gap="2">
              <Heading as="h3" size="3" className="flex items-center gap-2">
                <Settings className="size-5" />
                Server Information
              </Heading>
            </Flex>
            <Box className="space-y-4 text-sm">
              <div>
                <p className="font-medium">Name</p>
                <p>{server.name}</p>
              </div>
              <div>
                <p className="font-medium">Status</p>
                <Badge className={statusBadgeClass(server.status)}>
                  {server.status.charAt(0).toUpperCase() + server.status.slice(1)}
                </Badge>
              </div>
              <div>
                <p className="font-medium">Description</p>
                <p className="text-muted-foreground">{server.description || "—"}</p>
              </div>
              <div>
                <p className="font-medium">Endpoint</p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="bg-muted rounded px-2 py-1 text-xs">{server.endpoint}</code>
                  <IconButton variant="ghost" asChild aria-label="Open endpoint">
                    <a href={server.endpoint} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4" />
                    </a>
                  </IconButton>
                </div>
              </div>
              <div>
                <p className="font-medium">Transport</p>
                <p>{server.transport?.toUpperCase()}</p>
              </div>
              <div>
                <p className="font-medium">Authentication Type</p>
                <Badge variant="soft" color="gray" className="gap-1">
                  <AuthIcon className="size-3" />
                  {auth.label}
                </Badge>
              </div>

              {server.auth_type === "oauth" ? (
                <div className="space-y-1">
                  {typeof config.authorizationEndpoint === "string" &&
                  config.authorizationEndpoint ? (
                    <p>
                      <strong>Authorization URL:</strong>{" "}
                      <code className="bg-muted rounded px-1 text-xs">
                        {config.authorizationEndpoint}
                      </code>
                    </p>
                  ) : null}
                  {typeof config.tokenEndpoint === "string" && config.tokenEndpoint ? (
                    <p>
                      <strong>Token URL:</strong>{" "}
                      <code className="bg-muted rounded px-1 text-xs">{config.tokenEndpoint}</code>
                    </p>
                  ) : null}
                  {typeof config.clientId === "string" && config.clientId ? (
                    <p>
                      <strong>Client ID:</strong>{" "}
                      <code className="bg-muted rounded px-1 text-xs">{config.clientId}</code>
                    </p>
                  ) : null}
                  {typeof config.scope === "string" && config.scope ? (
                    <p>
                      <strong>Scopes:</strong>{" "}
                      <code className="bg-muted rounded px-1 text-xs">{config.scope}</code>
                    </p>
                  ) : null}
                </div>
              ) : null}

              {server.auth_type === "apikey" && server.headers ? (
                <div className="space-y-1">
                  {Object.entries(server.headers).map(([header, value]) => (
                    <p key={header}>
                      <strong>Header:</strong>{" "}
                      <code className="bg-muted rounded px-1 text-xs">
                        {header}: {value}
                      </code>
                    </p>
                  ))}
                </div>
              ) : null}

              <div>
                <p className="font-medium">Server Logo</p>
                <ServerLogo
                  src={serverLogoUrl(server)}
                  name={server.name}
                  className="mt-1 h-12 w-20"
                />
              </div>
            </Box>
          </Card>

          {tools.length > 0 ? (
            <Card variant="classic" size="2">
              <Flex direction="column" gap="2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <Heading as="h3" size="3" className="flex items-center gap-2">
                      <Wrench className="size-5" />
                      Available Tools ({enabledTools})
                    </Heading>
                    <Text as="p" size="2" color="gray">
                      Tools provided by this MCP server
                    </Text>
                  </div>
                  <Button
                    variant="outline"
                    size="1"
                    disabled={toolsLoading}
                    onClick={() => void refreshTools()}
                  >
                    {toolsLoading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                    Refresh Tools
                  </Button>
                </div>
              </Flex>
              <Box className="space-y-2">
                {toolsError ? (
                  <p role="alert" className="text-destructive text-sm">
                    {toolsError}
                  </p>
                ) : null}
                {tools.map((tool) => (
                  <div
                    key={tool.name}
                    className={`rounded-md border p-3 ${
                      tool.enabled !== false ? "border-green-200 bg-green-50" : "bg-muted/40"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="text-sm font-medium">{tool.name}</code>
                      <Badge variant={tool.enabled !== false ? "solid" : "soft"}>
                        {tool.enabled !== false ? "Enabled" : "Disabled"}
                      </Badge>
                    </div>
                    {tool.description ? (
                      <p className="text-muted-foreground mt-1 text-sm">{tool.description}</p>
                    ) : null}
                    {tool.inputSchema ? (
                      <details className="mt-2">
                        <summary className="text-muted-foreground cursor-pointer text-xs">
                          Input Schema
                        </summary>
                        <pre className="bg-muted mt-1 overflow-auto rounded p-2 text-xs">
                          {JSON.stringify(tool.inputSchema, null, 2)}
                        </pre>
                      </details>
                    ) : null}
                  </div>
                ))}
              </Box>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card variant="classic" size="2">
            <Flex direction="column" gap="2">
              <Heading as="h3" size="3" className="flex items-center gap-2">
                <Send className="size-5" />
                Submission Details
              </Heading>
            </Flex>
            <Box className="space-y-1 text-sm">
              <p className="font-medium">Submitted By</p>
              <p>{server.submitter_username || "Unknown"}</p>
              {server.submitter_email ? (
                <p className="text-muted-foreground">{server.submitter_email}</p>
              ) : null}
            </Box>
          </Card>

          {server.submission_note ? (
            <Card variant="classic" size="2">
              <Flex direction="column" gap="2">
                <Heading as="h3" size="3">
                  Submission Note
                </Heading>
              </Flex>
              <Box>
                <p className="text-sm">{server.submission_note}</p>
              </Box>
            </Card>
          ) : null}

          {server.proposed_config ? (
            <Card variant="classic" size="2">
              <Flex direction="column" gap="2">
                <Heading as="h3" size="3">
                  Proposed Configuration
                </Heading>
                <Text as="p" size="2" color="gray">
                  Differences between the live server and the pending submission.
                </Text>
              </Flex>
              <Box>
                <ConfigDiff
                  current={{
                    name: server.name,
                    description: server.description,
                    endpoint: server.endpoint,
                    transport: server.transport,
                    auth_type: server.auth_type,
                    auth_config: server.auth_config,
                    headers: server.headers,
                    allowed_tools: server.allowed_tools,
                    logo_key: server.logo_key,
                  }}
                  proposed={server.proposed_config}
                />
              </Box>
            </Card>
          ) : null}

          <Card variant="classic" size="2">
            <Flex direction="column" gap="2">
              <Heading as="h3" size="3" className="flex items-center gap-2">
                <Clock className="size-5" />
                Timeline
              </Heading>
            </Flex>
            <Box className="space-y-3 text-sm">
              <div>
                <p className="font-medium">Created</p>
                <p className="text-muted-foreground">{formatLongDate(server.created_at)}</p>
              </div>
              <div>
                <p className="font-medium">Last Updated</p>
                <p className="text-muted-foreground">{formatLongDate(server.modified_at)}</p>
              </div>
            </Box>
          </Card>

          <Card variant="classic" size="2">
            <Flex direction="column" gap="2">
              <Heading as="h3" size="3">
                Technical Details
              </Heading>
            </Flex>
            <Box>
              <p className="text-sm font-medium">Server ID</p>
              <code className="bg-muted mt-1 block rounded p-2 text-xs break-all">{server.id}</code>
            </Box>
          </Card>
        </div>
      </div>

      <Dialog.Root open={deleteOpen} onOpenChange={setDeleteOpen}>
        <Dialog.Content>
          <Flex direction="column" gap="2">
            <Dialog.Title className="flex items-center gap-2">
              <Trash2 className="size-5" />
              Delete Server
            </Dialog.Title>
            <Dialog.Description>
              Are you sure you want to delete <strong>{server.name}</strong>?
            </Dialog.Description>
          </Flex>
          <div className="space-y-2 text-sm">
            <p className="text-destructive">
              <strong>Warning:</strong> This action will impact any active Profiles that have this
              server installed. Users will lose access to this server and its tools.
            </p>
            <p className="font-medium">This action cannot be undone.</p>
          </div>
          <Flex justify="end" gap="3" mt="4">
            <Button variant="outline" disabled={deleting} onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button color="red" disabled={deleting} onClick={() => void deleteServer()}>
              {deleting ? "Deleting..." : "Delete Server"}
            </Button>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>
    </PageContainer>
  );
}
