import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, KeyRound, Server, ShieldCheck, TestTube2 } from "lucide-react";
import { PageContainer, PageHeader } from "@/components/common/page-header";
import { Badge } from "@radix-ui/themes";
import { Button } from "@radix-ui/themes";
import { Box, Card, Flex, Heading, Text } from "@radix-ui/themes";

export default function DocsCreateMcpServersPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Create MCP Servers"
        description="Register an MCP server, verify its connection, and submit it for review so others can install it."
        actions={
          <Button asChild>
            <Link to="/mcp-servers/register">
              Register Server
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <Server className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              1. Server details
            </Heading>
            <Text as="p" size="2" color="gray">
              Provide the server name, endpoint URL, and a description. The name must be unique in
              the registry.
            </Text>
          </Flex>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <ShieldCheck className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              2. Authentication
            </Heading>
            <Text as="p" size="2" color="gray">
              Choose None, OAuth, or API Key depending on how the upstream MCP server protects its
              endpoint.
            </Text>
          </Flex>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <TestTube2 className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              3. Test the connection
            </Heading>
            <Text as="p" size="2" color="gray">
              Run the connection test to discover the tools the server exposes. Fix any
              authentication or networking errors before continuing.
            </Text>
          </Flex>
        </Card>
        <Card variant="classic" size="2">
          <Flex direction="column" gap="2">
            <CheckCircle2 className="text-muted-foreground mb-2 size-5" />
            <Heading as="h3" size="3" className="text-lg">
              4. Submit for review
            </Heading>
            <Text as="p" size="2" color="gray">
              Submit the registration. A registry manager reviews the server metadata and approves
              or rejects it.
            </Text>
          </Flex>
        </Card>
      </div>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            Authentication options
          </Heading>
          <Text as="p" size="2" color="gray">
            Pick the method that matches the upstream MCP server.
          </Text>
        </Flex>
        <Box className="space-y-4">
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Server className="size-4" /> None
            </h3>
            <p className="text-muted-foreground text-sm">
              For public or network-restricted servers that do not require credentials.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="size-4" /> OAuth
            </h3>
            <p className="text-muted-foreground text-sm">
              MCP Relay discovers the server's authorization server metadata and performs the OAuth
              flow for each user.
            </p>
          </div>
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="size-4" /> API Key
            </h3>
            <p className="text-muted-foreground text-sm">
              Supply the header name and value the server expects. The value is stored securely and
              never displayed again.
            </p>
          </div>
        </Box>
      </Card>

      <Card variant="classic" size="2">
        <Flex direction="column" gap="2">
          <Heading as="h3" size="3">
            Registration checklist
          </Heading>
        </Flex>
        <Box>
          <ul className="space-y-2 text-sm">
            {[
              "The endpoint is reachable over HTTPS (localhost is allowed for development).",
              "The name is unique and descriptive enough for users to recognize.",
              "The connection test succeeds and the expected tools are discovered.",
              "Authentication credentials are valid and scoped to the minimum required access.",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" />
                {item}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge variant="soft" color="gray">
              Draft
            </Badge>
            <Badge variant="soft" color="gray">
              Pending review
            </Badge>
            <Badge variant="soft" color="gray">
              Published
            </Badge>
          </div>
        </Box>
      </Card>
    </PageContainer>
  );
}
