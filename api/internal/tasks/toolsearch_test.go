package tasks

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"mcp-relay/api/internal/ai"
)

func searchCatalog() []ai.ToolDef {
	return []ai.ToolDef{
		{Name: "gitlab_list_projects", Server: "GitLab", Description: "List projects the user can access."},
		{Name: "gitlab_list_groups", Server: "GitLab", Description: "List groups for the user."},
		{Name: "gitlab_search", Server: "GitLab", Description: "Search across GitLab."},
		{Name: "notion_search", Server: "Notion", Description: "Search Notion pages and databases."},
		{Name: "notion_list_pages", Server: "Notion", Description: "Browse recently edited documents."},
	}
}

func TestToolSearchRanksRelevantTools(t *testing.T) {
	ts := newToolSearch(searchCatalog())
	if ts == nil {
		t.Fatal("expected tool search")
	}
	payload, loaded, matched := ts.Search("list all of my GitLab repo", 8)
	if loaded == 0 || matched == 0 {
		t.Fatalf("loaded=%d matched=%d payload=%s", loaded, matched, payload)
	}
	var result toolSearchResult
	if err := json.Unmarshal([]byte(payload), &result); err != nil {
		t.Fatalf("payload: %v", err)
	}
	if len(result.Matches) == 0 {
		t.Fatalf("no matches: %s", payload)
	}
	top := result.Matches[0].Name
	if !strings.HasPrefix(top, "gitlab_") {
		t.Fatalf("top match = %q, want a gitlab tool (payload=%s)", top, payload)
	}
	var hasProjects bool
	for _, match := range result.Matches {
		if match.Name == "gitlab_list_projects" {
			hasProjects = true
		}
	}
	if !hasProjects {
		t.Fatalf("gitlab_list_projects not in matches: %s", payload)
	}

	current := ts.Current()
	if len(current) != 1+loaded {
		t.Fatalf("current tools = %d, want search + %d", len(current), loaded)
	}
	if current[0].Name != ts.searchName {
		t.Fatalf("first current tool = %q", current[0].Name)
	}
	for _, match := range result.Matches {
		if !ts.IsActive(match.Name) {
			t.Fatalf("%q not active after search", match.Name)
		}
	}
}

func TestToolSearchNoMatchListsServers(t *testing.T) {
	ts := newToolSearch(searchCatalog())
	payload, loaded, matched := ts.Search("kubernetes cluster", 8)
	if loaded != 0 || matched != 0 {
		t.Fatalf("loaded=%d matched=%d", loaded, matched)
	}
	if !strings.Contains(payload, "GitLab") || !strings.Contains(payload, "Notion") {
		t.Fatalf("expected server list in %s", payload)
	}
	if len(ts.Current()) != 1 {
		t.Fatalf("no tools should be activated: %d", len(ts.Current()))
	}
}

func TestToolSearchCapsActiveTools(t *testing.T) {
	catalog := make([]ai.ToolDef, 0, 40)
	for i := 0; i < 40; i++ {
		catalog = append(catalog, ai.ToolDef{
			Name:        fmt.Sprintf("server_tool_%02d", i),
			Server:      "Server",
			Description: "Common maintenance tool.",
		})
	}
	ts := newToolSearch(catalog)
	ts.Search("common maintenance", 20)
	if got := ts.ActiveSize(); got != 20 {
		t.Fatalf("active = %d, want 20", got)
	}
	for i := 20; i < 30; i++ {
		ts.activate(catalog[i])
	}
	if got := ts.ActiveSize(); got != maxActiveTools {
		t.Fatalf("active = %d, want cap %d", got, maxActiveTools)
	}
}

func TestToolSearchNameCollision(t *testing.T) {
	catalog := []ai.ToolDef{
		{Name: "tool_search", Description: "An MCP tool that happens to be named tool_search."},
		{Name: "gitlab_list_projects", Server: "GitLab", Description: "List projects."},
	}
	ts := newToolSearch(catalog)
	if ts.searchName == "tool_search" {
		t.Fatalf("search tool name collides with catalog")
	}
	if !strings.Contains(ts.EnsureSystemPrompt("system"), ts.searchName) {
		t.Fatalf("system prompt does not mention %q", ts.searchName)
	}
	once := ts.EnsureSystemPrompt("system")
	twice := ts.EnsureSystemPrompt(once)
	if once != twice {
		t.Fatalf("system prompt was appended twice")
	}
}
