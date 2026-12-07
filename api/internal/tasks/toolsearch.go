package tasks

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"unicode"

	"mcp-relay/api/internal/ai"
)

const (
	defaultToolSearchLimit = 8
	maxToolSearchLimit     = 20
	maxActiveTools         = 24
	toolSearchBaseName     = "tool_search"
)

// toolSearch implements deferred MCP tool loading: the model starts with a
// single search tool instead of every MCP tool definition, and searches load
// matching schemas for the next turn.
type toolSearch struct {
	searchName string
	searchDef  ai.ToolDef
	catalog    []ai.ToolDef
	byName     map[string]ai.ToolDef
	active     []ai.ToolDef
	activeSet  map[string]struct{}
	servers    []string
}

func newToolSearch(catalog []ai.ToolDef) *toolSearch {
	if len(catalog) == 0 {
		return nil
	}
	ts := &toolSearch{
		catalog:   make([]ai.ToolDef, 0, len(catalog)),
		byName:    make(map[string]ai.ToolDef, len(catalog)),
		activeSet: make(map[string]struct{}, maxActiveTools),
	}
	seenServers := map[string]struct{}{}
	for _, tool := range catalog {
		if tool.Name == "" {
			continue
		}
		if _, exists := ts.byName[tool.Name]; exists {
			continue
		}
		ts.catalog = append(ts.catalog, tool)
		ts.byName[tool.Name] = tool
		if tool.Server != "" {
			if _, ok := seenServers[tool.Server]; !ok {
				seenServers[tool.Server] = struct{}{}
				ts.servers = append(ts.servers, tool.Server)
			}
		}
	}
	if len(ts.catalog) == 0 {
		return nil
	}
	sort.Strings(ts.servers)

	ts.searchName = toolSearchBaseName
	if _, exists := ts.byName[ts.searchName]; exists {
		for i := 1; ; i++ {
			candidate := fmt.Sprintf("relay_tool_search_%d", i)
			if _, taken := ts.byName[candidate]; !taken {
				ts.searchName = candidate
				break
			}
		}
	}
	ts.searchDef = ai.ToolDef{
		Name: ts.searchName,
		Description: "Search the connected MCP tools. MCP tool definitions are not loaded by default; " +
			"call this with a short description of what you need. Matching tools become available " +
			"on your next turn.",
		Parameters: json.RawMessage(`{"type":"object","properties":{"query":{"type":"string","description":"Short description of the task or tool you need, for example \"list gitlab projects\"."},"limit":{"type":"integer","minimum":1,"maximum":20,"description":"Maximum number of tools to load (default 8)."}},"required":["query"],"additionalProperties":false}`),
	}
	return ts
}

// Current returns the tools to advertise on the next model turn.
func (ts *toolSearch) Current() []ai.ToolDef {
	if ts == nil {
		return nil
	}
	out := make([]ai.ToolDef, 0, len(ts.active)+1)
	out = append(out, ts.searchDef)
	out = append(out, ts.active...)
	return out
}

func (ts *toolSearch) IsSearch(name string) bool {
	return ts != nil && name == ts.searchName
}

func (ts *toolSearch) Has(name string) bool {
	if ts == nil {
		return false
	}
	_, ok := ts.byName[name]
	return ok
}

func (ts *toolSearch) IsActive(name string) bool {
	if ts == nil {
		return false
	}
	_, ok := ts.activeSet[name]
	return ok
}

func (ts *toolSearch) activate(tool ai.ToolDef) bool {
	if ts == nil {
		return false
	}
	if _, ok := ts.activeSet[tool.Name]; ok {
		return false
	}
	ts.activeSet[tool.Name] = struct{}{}
	ts.active = append(ts.active, tool)
	if len(ts.active) > maxActiveTools {
		dropped := ts.active[0]
		ts.active = ts.active[1:]
		delete(ts.activeSet, dropped.Name)
	}
	return true
}

type toolSearchMatch struct {
	Name        string `json:"name"`
	Server      string `json:"server,omitempty"`
	Description string `json:"description,omitempty"`
	Loaded      bool   `json:"loaded"`
}

type toolSearchResult struct {
	Query   string            `json:"query"`
	Matches []toolSearchMatch `json:"matches"`
	Note    string            `json:"note,omitempty"`
}

// Search ranks the catalog, loads the best matches and returns the JSON tool
// result. It also reports how many tools were newly loaded.
func (ts *toolSearch) Search(query string, limit int) (payload string, loaded, matched int) {
	if ts == nil {
		return `{"matches":[],"note":"tool search is not available"}`, 0, 0
	}
	q := strings.TrimSpace(query)
	if limit <= 0 {
		limit = defaultToolSearchLimit
	}
	if limit > maxToolSearchLimit {
		limit = maxToolSearchLimit
	}
	result := toolSearchResult{Query: q}
	if q == "" {
		result.Note = "query is required; describe what you need to do"
		raw, _ := json.Marshal(result)
		return string(raw), 0, 0
	}

	tokens := searchTokens(q)
	phrase := strings.ToLower(q)
	type scoredTool struct {
		tool  ai.ToolDef
		score float64
	}
	scored := make([]scoredTool, 0, len(ts.catalog))
	for _, tool := range ts.catalog {
		if score := scoreTool(tool, tokens, phrase); score > 0 {
			scored = append(scored, scoredTool{tool: tool, score: score})
		}
	}
	matched = len(scored)
	if len(scored) == 0 {
		result.Note = ts.noMatchNote()
		raw, _ := json.Marshal(result)
		return string(raw), 0, 0
	}
	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].score != scored[j].score {
			return scored[i].score > scored[j].score
		}
		return scored[i].tool.Name < scored[j].tool.Name
	})
	if len(scored) > limit {
		scored = scored[:limit]
	}
	for _, candidate := range scored {
		isLoaded := ts.activate(candidate.tool)
		if isLoaded {
			loaded++
		}
		result.Matches = append(result.Matches, toolSearchMatch{
			Name:        candidate.tool.Name,
			Server:      candidate.tool.Server,
			Description: truncateSearchText(candidate.tool.Description, 240),
			Loaded:      isLoaded,
		})
	}
	if loaded > 0 {
		result.Note = fmt.Sprintf("Loaded %d tool(s). Call them directly by name on your next turn.", loaded)
	} else {
		result.Note = "These tools are already loaded. Call them directly by name."
	}
	if matched > len(scored) {
		result.Note += fmt.Sprintf(" %d more tools matched; refine the query to load them.", matched-len(scored))
	}
	raw, _ := json.Marshal(result)
	return string(raw), loaded, matched
}

func (ts *toolSearch) noMatchNote() string {
	note := "No tools matched."
	if len(ts.servers) > 0 {
		note += " Connected tool servers: " + strings.Join(ts.servers, ", ") + "."
	}
	note += " Try a shorter query or a server name."
	return note
}

// EnsureSystemPrompt appends the deferred-tool instructions once.
func (ts *toolSearch) EnsureSystemPrompt(system string) string {
	if ts == nil {
		return system
	}
	if strings.Contains(system, ts.searchName) {
		return system
	}
	instructions := ts.systemInstructions()
	if strings.TrimSpace(system) == "" {
		return instructions
	}
	return system + "\n\n" + instructions
}

func (ts *toolSearch) SystemServers() []string {
	if ts == nil {
		return nil
	}
	return append([]string(nil), ts.servers...)
}

func (ts *toolSearch) CatalogSize() int {
	if ts == nil {
		return 0
	}
	return len(ts.catalog)
}

func (ts *toolSearch) ActiveSize() int {
	if ts == nil {
		return 0
	}
	return len(ts.active)
}

func (ts *toolSearch) systemInstructions() string {
	var b strings.Builder
	b.WriteString("TOOL SEARCH\n")
	b.WriteString("MCP tool definitions are not loaded up front. Before saying an integration or tool is unavailable, call `")
	b.WriteString(ts.searchName)
	b.WriteString("` with a short description of what you need (for example \"list gitlab projects\"). ")
	b.WriteString("It returns matching tool names and makes their definitions available on your next turn; then call those tools directly by name.")
	if len(ts.servers) > 0 {
		b.WriteString(" Connected tool servers: ")
		b.WriteString(strings.Join(ts.servers, ", "))
		b.WriteString(".")
	}
	return b.String()
}

var toolSearchStopwords = map[string]struct{}{
	"a": {}, "an": {}, "and": {}, "the": {}, "of": {}, "my": {}, "me": {}, "i": {},
	"to": {}, "for": {}, "in": {}, "on": {}, "with": {}, "please": {}, "can": {}, "you": {},
	"help": {}, "we": {}, "it": {}, "is": {}, "are": {}, "all": {},
}

var toolSearchSynonyms = map[string][]string{
	"repo":         {"project", "repository"},
	"repos":        {"project", "repository"},
	"repository":   {"project"},
	"repositories": {"project"},
	"pr":           {"merge", "request"},
	"prs":          {"merge", "request"},
	"page":         {"pages"},
	"file":         {"files", "artifact"},
	"issue":        {"issues"},
	"event":        {"events"},
	"group":        {"groups"},
}

func searchTokens(query string) []string {
	raw := tokenizeSearch(query)
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	add := func(token string) {
		if len(token) < 2 {
			return
		}
		if _, ok := seen[token]; ok {
			return
		}
		seen[token] = struct{}{}
		out = append(out, token)
	}
	for _, token := range raw {
		add(token)
		for _, synonym := range toolSearchSynonyms[token] {
			add(synonym)
		}
	}
	return out
}

func tokenizeSearch(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})
}

func scoreTool(tool ai.ToolDef, tokens []string, phrase string) float64 {
	name := strings.ToLower(tool.Name)
	description := strings.ToLower(tool.Description)
	server := strings.ToLower(tool.Server)
	score := 0.0
	if phrase != "" {
		if strings.Contains(name, phrase) {
			score += 40
		}
		if strings.Contains(description, phrase) {
			score += 10
		}
	}
	for _, token := range tokens {
		if _, stop := toolSearchStopwords[token]; stop {
			continue
		}
		if strings.Contains(name, token) {
			score += 10
		}
		if server != "" && strings.Contains(server, token) {
			score += 6
		}
		if strings.Contains(description, token) {
			score += 2
		}
	}
	return score
}

func truncateSearchText(s string, limit int) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) <= limit {
		return s
	}
	return strings.TrimSpace(s[:limit]) + "…"
}
