# Team Planning Dashboard

A lightweight local web application for planning monthly team allocations across projects and internal initiatives.

The app provides:

- A month-by-month planning dashboard starting from the current month.
- Separate planning tables for projects and initiatives.
- Resource, project, and initiative management.
- Optional project documentation links.
- Allocation editing by cell with fixed percentages: 20%, 25%, 33%, 50%, 75%, and 100%.
- Capacity warnings when a resource is assigned above 100% in a month.
- Weekly detail pages with epics, tasks, local resources, progress and exports.
- A personal Kanban board for lightweight task tracking.
- Simple JSON persistence without a database.

## Tech Stack

- Python 3
- FastAPI
- Jinja templates
- Vanilla HTML, CSS, and JavaScript
- Local JSON storage

## Install

Create and activate a virtual environment:

```bash
python -m venv .venv
source .venv/bin/activate
```

On Windows:

```bash
.venv\Scripts\activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

## Run

```bash
python app.py
```

Then open:

```text
http://127.0.0.1:8000
```

Health check:

```text
http://127.0.0.1:8000/api/health
```

## Data Storage

All application data is stored in:

```text
data/config.json
```

The file contains:

- `settings`: dashboard options such as the visible month count.
- `resources`: team members or capacity resources.
- `projects`: client or delivery projects.
- `initiatives`: internal initiatives.
- `allocations`: monthly assignments connecting a resource to a project or initiative.
- `kanban_tasks`: personal Kanban cards shown in the main dashboard Kanban tab.

If `data/config.json` is missing, the app creates it automatically with a default structure.

The real `data/` folder is ignored by git. Do not commit local planning data.

## Template Data

Fake starter data is available in:

```text
data_template/
```

To start from the template data, copy it to `data/`:

```powershell
Copy-Item -Recurse -Force data_template data
```

On macOS/Linux:

```bash
cp -R data_template data
```

## Reset Data

Stop the app, delete:

```text
data/config.json
```

Then start the app again:

```bash
python app.py
```

The default JSON configuration will be recreated.

## Basic Concepts

Resources are the people or roles available for allocation. Each resource has a name, role, color, active flag, and order.

Projects are client or delivery workstreams. Each project has a name, client, status, color, and order.
Projects can also include an optional documentation link, shown from the main planning table next to `Plan detalle`.

Initiatives are internal or strategic workstreams. Each initiative has a name, description, status, color, and order.

Allocations connect one resource to one project or initiative in a specific month. Each allocation has a fixed percentage and optional notes.

Kanban tasks are personal cards managed from the main dashboard. They can move between `To Do`, `In Progress`, `Blocked`, and `Completed`, and can optionally reference a project or initiative.

## Project and Initiative Detail Pages

Each project and initiative has a detail planning page available from the main dashboard through the `Plan detalle` link.

Detail pages use weekly planning instead of monthly planning:

- Projects: `/projects/<project_id>`
- Initiatives: `/initiatives/<initiative_id>`

Each detail page has its own local JSON file:

```text
data/details/projects/<project_id>.json
data/details/initiatives/<initiative_id>.json
```

These files are created automatically the first time a detail page is opened.

Detail pages include:

- Local resources, independent from the main dashboard resources.
- Epics as parent rows.
- Tasks inside each epic.
- Week-by-week task assignments.
- Navigation for previous period, current week, and next period.
- A visible range selector for 1, 2, 3, or 6 months.

Weekly assignments do not use percentages. A task/week cell simply lists the local resources assigned to that task for that week.

Detail pages also support:

- Task completion checkboxes.
- Epic and overall progress bars.
- PDF print export.
- CSV export.

## Documentation

Additional guides are available in:

```text
docs/
```

- `docs/SETUP_AND_DATA.md`: local data, template data and repository hygiene.
- `docs/DETAIL_PLANNING.md`: detail page concepts, weekly planning and exports.
- `docs/MCP_IMPLEMENTATION_PLAN.md`: proposed MCP integration scope, tools, resources and sprint plan.
