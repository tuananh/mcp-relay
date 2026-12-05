import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Eye,
  Globe,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Server,
  Settings,
  ToggleLeft,
  ToggleRight,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import { copyToClipboard, formatDate, parseError } from "@/lib/utils";
import { PageContainer } from "@/components/common/page-header";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import {
  AgentInstructionsDialog,
  AGENTS,
  INSTRUCTIONS_CSS,
} from "@/components/profiles/agent-instructions";
import type { Profile, ProfileServer } from "@/lib/types";
import {
  Badge,
  Box,
  Button,
  Card,
  Dialog,
  DropdownMenu,
  Flex,
  Heading,
  IconButton,
  Spinner,
  Table,
  Text,
} from "@radix-ui/themes";

interface ConfigResponse {
  config?: Record<string, unknown>;
  auth_type?: string;
}

export default function ProfileDetailPage() {
  const { profileId = "" } = useParams<{ profileId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [selectedInstallation, setSelectedInstallation] = useState<ProfileServer | null>(null);
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState("");
  const [pendingRemove, setPendingRemove] = useState<ProfileServer | null>(null);
  const [pendingDelete, setPendingDelete] = useState(false);

  const successMessage = useMemo(() => {
    const installSuccess = searchParams.get("install_success");
    const oauthSuccess = searchParams.get("oauth_success");
    const server = searchParams.get("server");
    if (installSuccess && server) {
      return `Successfully installed "${server}" to this profile!`;
    }
    if (oauthSuccess && server) {
      return `Successfully authenticated "${server}"!`;
    }
    return "";
  }, [searchParams]);

  const loadProfile = useCallback(
    async (showLoading = true) => {
      if (showLoading) setLoading(true);
      setError("");
      try {
        const data = await api.get<{ profile: Profile }>(`/api/profiles/${profileId}`);
        setProfile(data.profile);
      } catch (err) {
        setError(parseError(err) || "Failed to fetch profile");
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [profileId],
  );

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = INSTRUCTIONS_CSS;
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, []);

  const servers = profile?.servers ?? [];
  const activeServers = servers.filter((server) => server.status === "active");
  const mcpUrl = `${window.location.origin}/api/profiles/${profileId}/mcp`;

  function openAgentInstructions(agentKey: string) {
    setSelectedAgent(agentKey);
    setInstructionsOpen(true);
  }

  async function toggleInstallation(installation: ProfileServer) {
    const status = installation.status === "active" ? "installed" : "active";
    try {
      setError("");
      await api.put(`/api/profiles/${profileId}/servers/${installation.id}`, { status });
      await loadProfile(false);
    } catch (err) {
      setError(parseError(err) || "Unknown error");
    }
  }

  async function openConfig(installation: ProfileServer) {
    setSelectedInstallation(installation);
    setConfigDialogOpen(true);
    setConfig({});
    setConfigError("");
    setConfigLoading(true);
    try {
      const data = await api.get<ConfigResponse>(
        `/api/profiles/${profileId}/servers/${installation.id}/config`,
      );
      setConfig(data.config ?? {});
    } catch (err) {
      setConfigError(parseError(err) || "Unknown error");
    } finally {
      setConfigLoading(false);
    }
  }

  async function removeInstallation(installation: ProfileServer) {
    try {
      await api.del(`/api/profiles/${profileId}/servers/${installation.id}`);
      await loadProfile(false);
    } catch (err) {
      setError(parseError(err) || "Unknown error");
    } finally {
      setPendingRemove(null);
    }
  }

  async function toggleProfileState() {
    const endpoint = activeServers.length > 0 ? "deactivate" : "reactivate";
    try {
      setError("");
      await api.post(`/api/profiles/${profileId}/${endpoint}`);
      await loadProfile(false);
    } catch (err) {
      setError(parseError(err) || "Unknown error");
    }
  }

  async function deleteProfile() {
    try {
      await api.del(`/api/profiles/${profileId}`);
      navigate("/profiles/manage");
    } catch (err) {
      setError(parseError(err) || "Unknown error");
      setPendingDelete(false);
    }
  }

  if (loading) {
    return (
      <PageContainer>
        <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
          <Spinner />
          Loading profile...
        </div>
      </PageContainer>
    );
  }

  if (!profile) {
    return (
      <PageContainer>
        <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
          <h2 className="text-2xl font-semibold">Profile not found</h2>
          <p className="text-muted-foreground text-sm">The requested profile could not be found.</p>
          <Button asChild variant="outline">
            <Link to="/profiles/manage">
              <ArrowLeft />
              Back to Profiles
            </Link>
          </Button>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-2">
            <IconButton variant="ghost" asChild aria-label="Back to profiles">
              <Link to="/profiles/manage">
                <ArrowLeft />
              </Link>
            </IconButton>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-semibold tracking-tight">{profile.name}</h1>
                <span className="text-muted-foreground inline-flex items-center gap-1 text-sm">
                  {profile.is_public ? (
                    <>
                      <Globe className="h-4 w-4" />
                      Public
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      Private
                    </>
                  )}
                </span>
              </div>
              {profile.description ? (
                <p className="text-muted-foreground text-sm">{profile.description}</p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => void loadProfile()} disabled={loading}>
              <RefreshCw />
              Refresh
            </Button>
            <Button variant="outline" asChild>
              <Link to={`/profiles/${profile.id}/edit`}>
                <Pencil />
                Edit
              </Link>
            </Button>
            <Button variant="outline" onClick={() => void toggleProfileState()}>
              {activeServers.length > 0 ? <PowerOff /> : <Power />}
              {activeServers.length > 0 ? "Deactivate" : "Reactivate"}
            </Button>
            {profile.name !== "default" ? (
              <Button color="red" onClick={() => setPendingDelete(true)}>
                <Trash2 />
                Delete
              </Button>
            ) : null}
            <Button asChild>
              <Link to="/mcp-servers/view">
                <Plus />
                Install Server
              </Link>
            </Button>
          </div>
        </div>

        {successMessage ? (
          <div className="flex items-center gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
            <CheckCircle2 className="size-4" />
            {successMessage}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="bg-destructive/15 border-destructive/20 text-destructive rounded-md border p-3 text-sm"
          >
            {error}
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Text as="p" size="2" color="gray" className="flex items-center gap-2">
              <Server className="size-4" />
              Installed Servers
            </Text>
            <Heading as="h3" size="3" className="text-3xl">
              {servers.length}
            </Heading>
          </Flex>
          <Box>
            <p className="text-muted-foreground text-sm">{activeServers.length} active</p>
          </Box>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Text as="p" size="2" color="gray" className="flex items-center gap-2">
              <Settings className="size-4" />
              Profile Type
            </Text>
            <Heading as="h3" size="3" className="text-3xl">
              {profile.is_public ? "Public" : "Private"}
            </Heading>
          </Flex>
          <Box>
            <p className="text-muted-foreground text-sm">
              {profile.is_public ? "Visible to all users" : "Only visible to you"}
            </p>
          </Box>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Text as="p" size="2" color="gray" className="flex items-center gap-2">
              <Eye className="size-4" />
              Created
            </Text>
            <Heading as="h3" size="3" className="text-3xl">
              {formatDate(profile.created_at)}
            </Heading>
          </Flex>
          <Box>
            <p className="text-muted-foreground text-sm">
              Modified {formatDate(profile.modified_at)}
            </p>
          </Box>
        </Card>
      </div>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3" className="flex items-center gap-2">
            <Globe className="size-5 text-blue-600" />
            MCP Server Installation
          </Heading>
          <Text as="p" size="2" color="gray">
            Connect to this profile as a virtual MCP server from your agent / AI app
          </Text>
        </Flex>
        <Box className="space-y-4">
          <p className="text-sm font-medium">
            Pick your agent / AI app to learn how to add this profile:
          </p>
          <div className="grid grid-cols-6 gap-6 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-11">
            {AGENTS.map((agent) => (
              <button
                key={agent.key}
                type="button"
                title={agent.name}
                aria-label={agent.name}
                onClick={() => openAgentInstructions(agent.key)}
                className="flex aspect-square items-center justify-center rounded-md border bg-white p-2 transition-colors hover:bg-muted"
              >
                <img
                  src={`/agents/${agent.key}.svg`}
                  alt={agent.name}
                  className="h-8 w-8 object-contain"
                  onError={(event) => {
                    event.currentTarget.src = "/agents/mcp.svg";
                  }}
                />
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">MCP Endpoint URL</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="bg-muted flex-1 overflow-x-auto rounded-md px-3 py-2 font-mono text-sm">
                {mcpUrl}
              </code>
              <Button
                variant="outline"
                onClick={() => {
                  void copyToClipboard(mcpUrl).catch(() => undefined);
                }}
              >
                <Copy />
                Copy
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">Active Servers</p>
            <p className="text-sm">
              This virtual MCP server aggregates <strong>{activeServers.length}</strong> active
              servers in this profile
            </p>
            {activeServers.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-600">
                <TriangleAlert className="size-4" />
                No active servers. Install and activate servers to use this connection.
              </div>
            ) : null}
          </div>
        </Box>
      </Card>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            Server Installations
          </Heading>
          <Text as="p" size="2" color="gray">
            Manage the MCP servers installed in this profile
          </Text>
        </Flex>
        <Box>
          {servers.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-4 py-10 text-center">
              <Server className="text-muted-foreground h-12 w-12" />
              <div className="space-y-1">
                <h3 className="font-semibold">No servers installed</h3>
                <p className="text-muted-foreground text-sm">
                  Install MCP servers to add functionality to this profile.
                </p>
              </div>
              <Button asChild>
                <Link to="/mcp-servers/view">
                  <Plus />
                  Browse Servers
                </Link>
              </Button>
            </div>
          ) : (
            <Table.Root>
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>Server</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Transport</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Auth Type</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>Installed</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell className="w-[70px]" />
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {servers.map((installation) => {
                  const tools = installation.allowed_tools ?? [];
                  const enabledTools = tools.filter((tool) => tool.enabled).length;
                  return (
                    <Table.Row key={installation.id}>
                      <Table.Cell>
                        <p className="font-medium">{installation.name}</p>
                        <p className="text-muted-foreground text-sm">{installation.server_name}</p>
                        {tools.length > 0 ? (
                          <p className="text-muted-foreground text-xs">
                            {enabledTools} of {tools.length} tools enabled
                          </p>
                        ) : null}
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex items-center gap-2">
                          <IconButton
                            variant="ghost"

                            className="size-7"
                            aria-label={
                              installation.status === "active"
                                ? `Deactivate ${installation.name}`
                                : `Activate ${installation.name}`
                            }
                            onClick={() => void toggleInstallation(installation)}
                          >
                            {installation.status === "active" ? (
                              <ToggleRight className="size-5 text-green-600" />
                            ) : (
                              <ToggleLeft className="text-muted-foreground size-5" />
                            )}
                          </IconButton>
                          <Badge variant={installation.status === "active" ? "solid" : "soft"}>
                            {installation.status === "active" ? "Active" : "Installed"}
                          </Badge>
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        <Badge variant="outline">{installation.transport}</Badge>
                      </Table.Cell>
                      <Table.Cell>
                        <Badge variant="outline">{installation.auth_type}</Badge>
                      </Table.Cell>
                      <Table.Cell>{formatDate(installation.created_at)}</Table.Cell>
                      <Table.Cell>
                        <DropdownMenu.Root>
                          <DropdownMenu.Trigger>
                            <IconButton variant="ghost" aria-label="Installation actions">
                              <MoreHorizontal />
                            </IconButton>
                          </DropdownMenu.Trigger>
                          <DropdownMenu.Content align="end">
                            <DropdownMenu.Item onClick={() => void openConfig(installation)}>
                              <Settings />
                              View Config
                            </DropdownMenu.Item>
                            <DropdownMenu.Separator />
                            <DropdownMenu.Item
                              className="text-destructive"
                              onClick={() => setPendingRemove(installation)}
                            >
                              <Trash2 />
                              Remove
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Root>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table.Root>
          )}
        </Box>
      </Card>

      <AgentInstructionsDialog
        open={instructionsOpen}
        onOpenChange={setInstructionsOpen}
        agentKey={selectedAgent}
        mcpUrl={mcpUrl}
        profileName={profile.name}
      />

      <Dialog.Root open={configDialogOpen} onOpenChange={setConfigDialogOpen}>
        <Dialog.Content>
          <Flex direction="column" gap="2">
            <Dialog.Title>Server Configuration</Dialog.Title>
            <Dialog.Description>
              Configuration for &quot;{selectedInstallation?.name ?? ""}&quot;
            </Dialog.Description>
          </Flex>
          {configLoading ? (
            <div className="text-muted-foreground flex items-center gap-2 py-4 text-sm">
              <Loader2 className="size-4 animate-spin" />
              Loading configuration...
            </div>
          ) : configError ? (
            <p role="alert" className="text-destructive text-sm">
              {configError}
            </p>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1">
                <p className="text-sm font-medium">Server Details</p>
                <p className="text-sm">
                  <strong>Name:</strong> {selectedInstallation?.server_name}
                </p>
                <p className="text-sm">
                  <strong>Endpoint:</strong> {selectedInstallation?.endpoint}
                </p>
                <p className="text-sm">
                  <strong>Transport:</strong> {selectedInstallation?.transport}
                </p>
                <p className="text-sm">
                  <strong>Auth Type:</strong> {selectedInstallation?.auth_type}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">Configuration</p>
                <pre className="bg-muted max-h-64 overflow-auto rounded-md p-3 text-xs">
                  {JSON.stringify(config, null, 2)}
                </pre>
              </div>
            </div>
          )}
          <Flex justify="end" gap="3" mt="4">
            <Button variant="outline" onClick={() => setConfigDialogOpen(false)}>
              Close
            </Button>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      <ConfirmDialog
        open={pendingRemove !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemove(null);
        }}
        title="Remove Server"
        description={
          pendingRemove
            ? `Remove "${pendingRemove.name}" from this profile? This action cannot be undone.`
            : undefined
        }
        confirmLabel="Remove"
        destructive
        onConfirm={async () => {
          if (pendingRemove) await removeInstallation(pendingRemove);
        }}
      />

      <ConfirmDialog
        open={pendingDelete}
        onOpenChange={setPendingDelete}
        title="Delete Profile"
        description={`Are you sure you want to delete the profile "${profile.name}"? This action cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={deleteProfile}
      />
    </PageContainer>
  );
}
