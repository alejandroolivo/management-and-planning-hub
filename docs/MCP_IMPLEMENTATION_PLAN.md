# MCP Implementation Plan

This document defines a proposed implementation plan for exposing the Team Planning Dashboard through an MCP server.

The goal is not to implement MCP immediately, but to define what an agentic system should be able to read, analyze, and modify safely.

## Objectives

The MCP integration should let an agent:

- Read the current monthly portfolio plan.
- Read project and initiative detail plans.
- Analyze capacity, overloads, underallocations, and planning gaps.
- Create and update resources, projects, initiatives, epics, tasks, and assignments.
- Produce planning summaries and export-ready data.
- Make controlled modifications with clear validation and optional confirmation.

The MCP server should treat the existing FastAPI app and JSON files as the source of truth. The first version should avoid introducing a database.

## Non-Goals

The initial MCP implementation should not:

- Add authentication to the web app.
- Replace the existing FastAPI API.
- Introduce a database.
- Allow unconstrained filesystem access.
- Let agents edit arbitrary files.
- Run shell commands through MCP.

## Proposed Architecture

Recommended approach:

```text
Agent / MCP client
        |
        v
MCP server
        |
        v
Planning service layer
        |
        v
Existing JSON persistence helpers / FastAPI-compatible logic
        |
        v
data/config.json
data/details/projects/*.json
data/details/initiatives/*.json
```

The MCP server should reuse the same domain logic as the FastAPI backend where possible.

The best long-term refactor would be:

```text
app.py
planning/
  storage.py
  main_config.py
  detail_config.py
  validation.py
  capacity.py
mcp_server.py
```

FastAPI routes and MCP tools should both call the same `planning/` functions.

## Data Domains

### Main Dashboard Data

The MCP server should expose:

- Settings:
  - visible month count
- Global resources:
  - name
  - role
  - color
  - active flag
  - order
- Projects:
  - name
  - client
  - status
  - documentation URL
  - color
  - order
- Initiatives:
  - name
  - description
  - status
  - color
  - order
- Monthly allocations:
  - type: project or initiative
  - item ID
  - resource ID
  - month
  - percentage
  - notes

### Detail Planning Data

For each project or initiative detail page, MCP should expose:

- Detail settings:
  - visible months
  - start week
- Local resources:
  - name
  - role
  - color
  - active flag
  - order
- Epics:
  - title
  - description
  - color
  - order
  - collapsed flag
  - calculated progress
- Tasks:
  - epic ID
  - title
  - description
  - status
  - done/active state
  - order
- Weekly assignments:
  - task ID
  - local resource ID
  - ISO week
  - notes

## MCP Resources

Resources are read-oriented data endpoints exposed to agents.

Suggested resources:

### `planning://config`

Returns the full main dashboard config.

Use cases:

- Understand the current portfolio.
- Analyze capacity.
- List resources, projects, initiatives, and monthly allocations.

### `planning://summary`

Returns a compact summary:

- number of active resources
- number of projects
- number of initiatives
- visible month range
- capacity warnings
- underallocation summary

Use cases:

- Fast context loading.
- Agent status reports.

### `planning://resources`

Returns global resources only.

### `planning://projects`

Returns project list with documentation URLs and high-level monthly allocation summary.

### `planning://initiatives`

Returns initiative list with high-level monthly allocation summary.

### `planning://capacity/{month}`

Returns per-resource capacity for one month.

Example:

```json
{
  "month": "2026-07",
  "resources": [
    {
      "resource_id": "res_demo_alex",
      "name": "Alex Demo",
      "total_percentage": 75,
      "status": "underallocated"
    }
  ]
}
```

### `planning://details/project/{project_id}`

Returns the full detail config for a project.

### `planning://details/initiative/{initiative_id}`

Returns the full detail config for an initiative.

### `planning://details/project/{project_id}/summary`

Returns compact project detail summary:

- epics
- tasks completed vs total
- weekly assignment count
- unassigned tasks
- overloaded local resources if such logic is added later

### `planning://details/initiative/{initiative_id}/summary`

Same as project summary, adapted to initiatives.

## MCP Tools

Tools are mutation or action endpoints exposed to agents.

The first implementation should separate read-only tools from write tools. Write tools should validate aggressively and return clear diffs.

## Read Tools

### `get_dashboard`

Returns dashboard data, optionally compact.

Inputs:

```json
{
  "compact": true
}
```

### `get_capacity_report`

Calculates capacity across a month range.

Inputs:

```json
{
  "start_month": "2026-06",
  "months": 6,
  "include_underallocated": true,
  "include_overallocated": true
}
```

### `get_item_detail`

Reads detail plan for one project or initiative.

Inputs:

```json
{
  "item_type": "project",
  "item_id": "proj_demo_alpha"
}
```

### `find_unassigned_work`

Finds tasks without weekly assignments in the visible detail range.

Inputs:

```json
{
  "item_type": "project",
  "item_id": "proj_demo_alpha",
  "weeks": 12
}
```

### `get_export_data`

Returns structured data equivalent to CSV/PDF exports.

Inputs:

```json
{
  "item_type": "project",
  "item_id": "proj_demo_alpha",
  "format": "table"
}
```

## Write Tools

### `create_resource`

Creates a global dashboard resource.

### `update_resource`

Updates a global dashboard resource.

### `create_project`

Creates a project with optional documentation URL.

### `update_project`

Updates project metadata.

### `create_initiative`

Creates an initiative.

### `update_initiative`

Updates initiative metadata.

### `set_monthly_allocation`

Creates or updates a monthly allocation.

Recommended behavior:

- If the same resource is already assigned to the same item/month, update it.
- Otherwise create a new allocation.
- Return resulting capacity impact.

Inputs:

```json
{
  "type": "project",
  "item_id": "proj_demo_alpha",
  "resource_id": "res_demo_alex",
  "month": "2026-07",
  "percentage": 50,
  "notes": "Planned support"
}
```

### `bulk_set_monthly_allocations`

Creates or updates allocations across several months.

Useful for agentic planning.

Inputs:

```json
{
  "type": "project",
  "item_id": "proj_demo_alpha",
  "resource_id": "res_demo_alex",
  "start_month": "2026-07",
  "months": 3,
  "percentage": 50,
  "notes": ""
}
```

### `create_epic`

Creates an epic in a project or initiative detail plan.

### `update_epic`

Updates an epic.

### `create_task`

Creates a task inside an epic.

### `update_task`

Updates a task.

### `set_task_done`

Marks a task as done or active.

Inputs:

```json
{
  "item_type": "project",
  "item_id": "proj_demo_alpha",
  "task_id": "task_demo_scope",
  "done": true
}
```

### `assign_local_resource_to_task_week`

Assigns a local resource to a task/week.

Inputs:

```json
{
  "item_type": "project",
  "item_id": "proj_demo_alpha",
  "task_id": "task_demo_scope",
  "resource_id": "local_res_demo_alex",
  "week": "2026-W25",
  "notes": ""
}
```

### `replace_task_week_assignments`

Replaces all assignments in one task/week cell.

Useful when an agent is asked to reorganize a cell.

Inputs:

```json
{
  "item_type": "project",
  "item_id": "proj_demo_alpha",
  "task_id": "task_demo_scope",
  "week": "2026-W25",
  "resource_ids": ["local_res_demo_alex", "local_res_demo_jordan"],
  "notes": "Pairing session"
}
```

### `reorder_item`

Generic reorder operation for:

- global resources
- projects
- initiatives
- local resources
- epics
- tasks

Inputs:

```json
{
  "scope": "detail_task",
  "item_type": "project",
  "item_id": "proj_demo_alpha",
  "id": "task_demo_scope",
  "direction": "up"
}
```

## Suggested Prompt/Agent Workflows

### Portfolio Review

Agent task:

> Review the next 6 months and identify overloaded people, underallocated people, and projects without coverage.

MCP calls:

1. `get_dashboard`
2. `get_capacity_report`
3. Optional: `get_item_detail` for risky projects

Output:

- summary
- warnings
- recommended adjustments
- optional proposed tool calls

### Planning Assistant

Agent task:

> Assign Alex Demo 50% to Demo Alpha Platform for the next 3 months.

MCP calls:

1. `get_dashboard`
2. `bulk_set_monthly_allocations`
3. `get_capacity_report`

Output:

- allocation result
- capacity impact
- warning if over 100%

### Detail Planning Assistant

Agent task:

> Create epics and tasks for a new technical discovery phase.

MCP calls:

1. `get_item_detail`
2. `create_epic`
3. `create_task`
4. `get_item_detail`

Output:

- created epics/tasks
- next recommended assignments

### Weekly Assignment Assistant

Agent task:

> Assign local resources to all unassigned tasks in the next four weeks.

MCP calls:

1. `find_unassigned_work`
2. `get_item_detail`
3. `assign_local_resource_to_task_week`
4. `get_export_data`

Output:

- assignments made
- remaining gaps

## Validation Rules

The MCP server should enforce the same validation as the web API:

- IDs must be valid.
- Project or initiative must exist in `data/config.json`.
- Global allocation percentages must be one of:
  - 20
  - 25
  - 33
  - 50
  - 75
  - 100
- Tasks must belong to an existing epic.
- Detail assignments must belong to an existing task and local resource.
- Deleting an epic removes child tasks and assignments.
- Deleting a task removes assignments.
- Deleting a local resource removes assignments.

Additional MCP-specific validation:

- No write operation should modify unrelated files.
- Bulk operations should return a per-item result list.
- Tools should fail atomically where practical.
- Write operations should include before/after summaries.

## Permission Model

Recommended modes:

### Read-Only Mode

Enabled by default.

Allowed:

- all resources
- read tools
- export-data tools

Blocked:

- create/update/delete tools
- reorder tools

### Write Mode

Explicitly enabled by config.

Allowed:

- create/update/delete tools
- reorder tools
- assignment tools

Recommended environment variable:

```text
PLANNING_MCP_WRITE_ENABLED=true
```

### Confirmed Write Mode

For agentic systems that support confirmations, tools can return proposed changes first.

Pattern:

1. Agent calls `propose_*`.
2. User reviews.
3. Agent calls `apply_change_set`.

This is safer for bulk replanning.

## Change Sets

For complex modifications, expose a change-set mechanism.

Example change set:

```json
{
  "id": "change_123",
  "summary": "Assign Alex Demo to Demo Alpha Platform for 3 months",
  "changes": [
    {
      "operation": "upsert_allocation",
      "item_id": "proj_demo_alpha",
      "resource_id": "res_demo_alex",
      "month": "2026-07",
      "percentage": 50
    }
  ],
  "warnings": []
}
```

This would allow agents to plan first and mutate second.

## Audit Log

MCP writes should append to a local audit log:

```text
data/audit/mcp_changes.jsonl
```

Each line should include:

- timestamp
- tool name
- inputs
- changed entity IDs
- before summary
- after summary
- success or error

This should be ignored by git because it lives under `data/`.

## Error Handling

Tool errors should be structured:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Task does not belong to an existing epic",
    "details": {
      "task_id": "task_123",
      "epic_id": "epic_missing"
    }
  }
}
```

Suggested error codes:

- `NOT_FOUND`
- `VALIDATION_ERROR`
- `WRITE_DISABLED`
- `CONFLICT`
- `INVALID_STATE`
- `IO_ERROR`

## Sprint Plan

## Sprint 0: Technical Preparation

Goal: prepare the codebase for MCP without adding MCP yet.

Tasks:

- Extract storage helpers from `app.py` into a `planning/` package.
- Extract validation logic into reusable functions.
- Extract capacity calculations into backend code.
- Add unit-style smoke scripts for JSON read/write operations.
- Confirm FastAPI behavior remains unchanged.

Deliverables:

- Shared domain/service layer.
- No MCP server yet.
- Web app still works exactly as before.

## Sprint 1: Read-Only MCP Server

Goal: expose planning data safely to agents.

Tasks:

- Add `mcp_server.py`.
- Implement resources:
  - `planning://config`
  - `planning://summary`
  - `planning://resources`
  - `planning://projects`
  - `planning://initiatives`
  - detail resources
- Implement read tools:
  - `get_dashboard`
  - `get_capacity_report`
  - `get_item_detail`
  - `find_unassigned_work`
  - `get_export_data`
- Add README section for running MCP.

Deliverables:

- Agents can inspect planning data.
- No mutation tools.
- Safe first integration point.

## Sprint 2: Controlled Write Tools

Goal: allow simple, validated modifications.

Tasks:

- Add write mode feature flag.
- Implement:
  - `create_project`
  - `update_project`
  - `create_initiative`
  - `update_initiative`
  - `create_resource`
  - `update_resource`
  - `set_monthly_allocation`
  - `create_epic`
  - `create_task`
  - `set_task_done`
  - `assign_local_resource_to_task_week`
- Return before/after summaries.
- Add audit log for all writes.

Deliverables:

- Agents can make basic safe modifications.
- All writes are validated and auditable.

## Sprint 3: Bulk Planning and Change Sets

Goal: support agentic replanning workflows.

Tasks:

- Implement:
  - `bulk_set_monthly_allocations`
  - `replace_task_week_assignments`
  - `reorder_item`
- Add change-set proposal flow:
  - `propose_change_set`
  - `apply_change_set`
  - `discard_change_set`
- Add conflict checks:
  - duplicate allocations
  - missing resources
  - deleted tasks
  - capacity warnings

Deliverables:

- Agents can propose multi-step changes.
- User can review complex changes before applying.

## Sprint 4: Export and Reporting Tools

Goal: let agents generate planning reports.

Tasks:

- Implement report-oriented tools:
  - portfolio summary
  - capacity report
  - project detail report
  - initiative detail report
- Return export-ready JSON/CSV strings.
- Optionally integrate with existing PDF print export data format.

Deliverables:

- Agents can produce stakeholder-ready planning summaries.
- Data is consistent with the UI exports.

## Sprint 5: Hardening

Goal: make the MCP integration reliable enough for daily use.

Tasks:

- Add file locking or optimistic concurrency checks.
- Add backups before write operations.
- Add recovery guidance for malformed JSON.
- Add automated smoke tests.
- Add schema examples for every tool.
- Document permission modes.

Deliverables:

- Safer write behavior.
- Better diagnostics.
- Operational docs.

## Open Questions

- Should MCP write tools be enabled by default or only by environment variable?
- Should bulk changes require explicit user confirmation?
- Should MCP expose current UI-visible ranges or all persisted data by default?
- Should PDF generation remain browser-only, or should MCP produce HTML/CSV export data only?
- Should documentation links be validated as reachable URLs, or only syntactically valid URLs?
- Should an agent be allowed to create new detail files automatically?

## Recommended First Step

Start with Sprint 0 and Sprint 1 only.

That gives agents read-only visibility into the planning system while keeping mutation risk at zero. Once the read API feels useful, add controlled write tools in Sprint 2.
