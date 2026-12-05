import { Link } from "react-router-dom";
import { ArrowRight, Bot, CheckCircle2, KeyRound, ShieldCheck, Wrench } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/common/page-header";
import { Badge } from "@radix-ui/themes";
import { Button } from "@radix-ui/themes";
import { Box, Card, Flex, Heading, Text } from "@radix-ui/themes";

const CLIENTS = [
  { name: "Claude", logo: "/agents/claude.svg" },
  { name: "Cursor", logo: "/agents/cursor.svg" },
  { name: "VS Code", logo: "/agents/vscode.svg" },
  { name: "Windsurf", logo: "/agents/windsurf.svg" },
  { name: "Cline", logo: "/agents/cline.svg" },
  { name: "Goose", logo: "/agents/goose.svg" },
  { name: "OpenAI", logo: "/agents/openai.svg" },
  { name: "Gemini", logo: "/agents/gemini.svg" },
];

export default function DocsUseMcpServersPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Use MCP Servers"
        description="Connect an MCP client to a profile and start using the tools installed in it."
        actions={
          <Button asChild>
            <Link to="/mcp-servers/view">
              Browse Servers
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 md:grid-cols-3">
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Bot className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              1. Choose a server
            </Heading>
            <Text as="p" size="2" color="gray">
              Browse the published server registry and install a server into one of your profiles.
            </Text>
          </Flex>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <ShieldCheck className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              2. Authorize access
            </Heading>
            <Text as="p" size="2" color="gray">
              The first time a client connects it opens a consent screen. Pick the profile to share
              and approve.
            </Text>
          </Flex>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Wrench className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              3. Use the tools
            </Heading>
            <Text as="p" size="2" color="gray">
              Your client discovers every enabled tool in the profile and can call them with the
              granted scopes.
            </Text>
          </Flex>
        </Card>
      </div>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            Client configuration
          </Heading>
          <Text as="p" size="2" color="gray">
            Point your MCP client at the profile endpoint. Most clients accept a URL and handle
            OAuth discovery automatically.
          </Text>
        </Flex>
        <Box className="space-y-4">
          <div className="bg-muted rounded-md p-4 font-mono text-sm">
            {`{
  "mcpServers": {
    "mcp-relay": {
      "url": "https://your-mcp-relay-host/api/profiles/<profile-id>/mcp"
    }
  }
}`}
          </div>
          <ul className="space-y-2 text-sm">
            {[
              "Authentication uses OAuth 2.1 with PKCE; no API keys are stored in the client configuration.",
              "Use one profile per project or team to keep tool permissions separate.",
              "Revoke a client any time from Client Apps.",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" />
                {item}
              </li>
            ))}
          </ul>
        </Box>
      </Card>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            Supported clients
          </Heading>
          <Text as="p" size="2" color="gray">
            Any MCP-compatible client that supports remote servers and OAuth works.
          </Text>
        </Flex>
        <Box>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {CLIENTS.map((client) => (
              <div key={client.name} className="flex items-center gap-2 rounded-md border p-3">
                <img src={client.logo} alt="" className="size-6" />
                <span className="text-sm">{client.name}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge variant="soft" color="gray">
              <KeyRound className="size-3" /> OAuth 2.1
            </Badge>
            <Badge variant="soft" color="gray">
              Streamable HTTP
            </Badge>
            <Badge variant="soft" color="gray">
              PKCE
            </Badge>
          </div>
        </Box>
      </Card>
    </PageContainer>
  );
}
