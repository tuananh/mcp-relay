import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Loader2, Pencil, Plug, Plus, RefreshCw, Search, X } from "lucide-react";
import { Badge, Box, Card, Flex, Heading, Text } from "@radix-ui/themes";
import { api } from "@/lib/api";
import { formatDate, parseError, slugify } from "@/lib/utils";
import { PageContainer, PageHeader } from "@/components/common/page-header";
import { Button, IconButton } from "@radix-ui/themes";
import { TextField } from "@radix-ui/themes";
import type { McpServer, Profile } from "@/lib/types";
import { ServerLogo, serverLogoUrl } from "@/components/servers/server-logo";

function serverDescription(server: McpServer): string | null {
  const proposed = server.proposed_config?.description;
  const value = server.description || (typeof proposed === "string" ? proposed : "");
  return value.trim() ? value : null;
}

export default function ServersViewPage() {
  const navigate = useNavigate();
  const [servers, setServers] = useState<McpServer[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [banner, setBanner] = useState(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    if (params.get("install_success") !== "true") return "";
    const server = params.get("server");
    return server ? `Successfully installed "${server}"!` : "Server installed successfully!";
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [serverResponse, profileResponse] = await Promise.all([
        api.get<{ servers: McpServer[] }>("/api/mcp/servers", { status: "published" }),
        api.get<{ profiles: Profile[] }>("/api/profiles"),
      ]);
      setServers(serverResponse.servers ?? []);
      setProfiles(profileResponse.profiles ?? []);
    } catch (err) {
      setError(parseError(err) || "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!banner) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has("install_success")) {
      window.history.replaceState({}, "", window.location.pathname);
    }
    const timer = window.setTimeout(() => setBanner(""), 5000);
    return () => window.clearTimeout(timer);
  }, [banner]);

  const defaultProfile = profiles.find((profile) => profile.name === "default");
  const filteredServers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return servers;
    return servers.filter(
      (server) =>
        server.name.toLowerCase().includes(needle) ||
        (server.description ?? "").toLowerCase().includes(needle),
    );
  }, [servers, query]);

  function installServer(server: McpServer) {
    const params = new URLSearchParams({
      server_id: server.id,
      ...(defaultProfile ? { profile_id: defaultProfile.id } : {}),
      name: slugify(server.name),
      status: "active",
    });
    navigate(`/mcp-servers/install?${params.toString()}`);
  }

  return (
    <PageContainer>
      <PageHeader
        title="MCP Server Registry"
        description="Browse and install published MCP servers to your profiles."
        actions={
          <>
            <Button variant="outline" onClick={() => void loadData()} disabled={loading}>
              <RefreshCw />
              Refresh
            </Button>
            <Button onClick={() => navigate("/mcp-servers/register")}>
              <Plus />
              Register Server
            </Button>
          </>
        }
      />

      {banner ? (
        <div className="flex items-center justify-between gap-3 rounded-md border border-green-200 bg-green-50 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-green-800">
            <CheckCircle2 className="size-4" />
            {banner}
          </div>
          <IconButton
            variant="ghost"

            className="size-7"
            aria-label="Dismiss"
            onClick={() => setBanner("")}
          >
            <X className="size-4" />
          </IconButton>
        </div>
      ) : null}

      {loading ? (
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="size-8 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 py-16">
          <p className="text-destructive text-sm">{error}</p>
          <Button variant="outline" onClick={() => void loadData()}>
            Try Again
          </Button>
        </div>
      ) : (
        <>
          <TextField.Root
            value={query}
            placeholder="Search servers..."
            aria-label="Search servers"
            className="max-w-md"
            onChange={(event) => setQuery(event.target.value)}
          >
            <TextField.Slot>
              <Search className="text-muted-foreground size-4" />
            </TextField.Slot>
          </TextField.Root>

          {servers.length === 0 ? (
            <Card>
              <Flex direction="column" align="center" gap="4" py="6" className="text-center">
                <Plug className="text-muted-foreground h-12 w-12" />
                <Box>
                  <Heading as="h3" size="3">
                    No published servers
                  </Heading>
                  <Text as="p" size="2" color="gray">
                    There are no published MCP servers available for installation yet.
                  </Text>
                </Box>
                <Button onClick={() => navigate("/mcp-servers/register")}>
                  <Plus />
                  Register First Server
                </Button>
              </Flex>
            </Card>
          ) : filteredServers.length === 0 ? (
            <Card>
              <Box py="6" className="text-center">
                <Text as="p" size="2" color="gray">
                  No servers match your search.
                </Text>
              </Box>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredServers.map((server) => {
                const description = serverDescription(server);
                return (
                  <Card key={server.id} className="h-fit" variant="classic" size="3">
                    <Flex align="start" gap="3" className="min-w-0">
                      <ServerLogo
                        src={serverLogoUrl(server)}
                        name={server.name}
                        className="h-12 w-12 rounded-md"
                      />
                      <Box className="min-w-0 flex-1">
                        <Heading as="h3" size="3" className="truncate">
                          {server.name}
                        </Heading>
                        {description ? (
                          <Text as="p" size="2" color="gray" className="mt-1 line-clamp-3">
                            {description}
                          </Text>
                        ) : null}
                      </Box>
                    </Flex>
                    <Flex direction="column" gap="3" mt="3">
                      <div className="flex flex-wrap items-center gap-2">
                        {server.transport ? (
                          <Badge
                            color="gray"
                            variant="soft"
                            size="2"
                            highContrast
                            className="uppercase tracking-wide"
                          >
                            {server.transport}
                          </Badge>
                        ) : null}
                        {server.auth_type ? (
                          <Badge
                            color={
                              server.auth_type === "oauth"
                                ? "green"
                                : server.auth_type === "apikey"
                                  ? "orange"
                                  : "gray"
                            }
                            variant="soft"
                            size="2"
                            highContrast
                            className="uppercase tracking-wide"
                          >
                            {server.auth_type}
                          </Badge>
                        ) : null}
                      </div>
                      <Text as="p" size="1" color="gray">
                        Created: {formatDate(server.created_at)}
                      </Text>
                      <Flex gap="2" align="center">
                        <Button
                          className="flex-1"
                          disabled={profiles.length === 0}
                          onClick={() => installServer(server)}
                        >
                          <Plug />
                          Install Server
                        </Button>
                        <IconButton
                          variant="outline"

                          aria-label={`Edit ${server.name}`}
                          onClick={() => navigate(`/mcp-servers/register?edit=${server.id}`)}
                        >
                          <Pencil />
                        </IconButton>
                      </Flex>
                      {profiles.length === 0 ? (
                        <Text as="p" size="1" color="gray" align="center">
                          Create a profile first to install servers
                        </Text>
                      ) : null}
                    </Flex>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
