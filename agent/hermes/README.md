# Wiring the Hermes agent

Hermes (Nous Research) answers riders, donors, survivors and churches over chat, using this repository's knowledge
through an MCP server. Nothing here holds customer data.

## 1. Add the MCP server

In `~/.hermes/config.yaml` on the machine Hermes runs on:

```yaml
mcp_servers:
  lake-merritt-station:
    command: node
    args: ["/srv/lakemerrittstation/agent/mcp-server.mjs"]
```

Or `hermes mcp add lake-merritt-station --command node ...`, then `/reload-mcp` in a running session. Check key names
against the current Hermes configuration reference.

Optional environment for the server (put the values in `~/.hermes/.env` or the service environment, never in Git):

| Variable | What it enables |
|---|---|
| `SUPABASE_URL`, `SUPABASE_KEY` | `fund_status` reads `v_relief_fund` and `v_church_fund` (totals only) |
| `SUPPORT_HANDOFF_URL` | `handoff_to_human` posts `{topic, summary, urgent}` to your helpdesk or n8n webhook |

## 2. Add the skill

Copy `skills/lake-merritt-concierge/` to `~/.hermes/skills/`. It tells Hermes when to use the tools, what to hand to a
person, and how to talk about money, survivors and churches.

## 3. Check it

```bash
node agent/build-dataset.mjs
```

`agent/datasets/qa.jsonl` has questions with the answer and the source each must come from, plus customer service cases
with the tool Hermes must call (`handoff_to_human` for refunds, applications and church enrollment). Run them through
Hermes and compare. `agent/datasets/knowledge.jsonl` is every passage the server searches, for any other retrieval setup.

## Tools

`search_knowledge`, `list_tours`, `get_tour`, `get_disaster`, `list_churches`, `fund_rules`, `fund_status`,
`handoff_to_human`.
