# Detail Planning Guide

Each project and initiative can have a detail planning page.

## Detail Pages

Project detail pages use:

```text
/projects/<project_id>
```

Initiative detail pages use:

```text
/initiatives/<initiative_id>
```

The main dashboard links to these pages through `Plan detalle`.

## Detail Data Files

Detail data is stored separately from the monthly dashboard:

```text
data/details/projects/<project_id>.json
data/details/initiatives/<initiative_id>.json
```

If the file does not exist, it is created automatically the first time the detail page is opened.

## Concepts

Epics are parent rows. They group tasks and show progress.

Tasks belong to one epic. They can be reordered and marked as done from the checkbox at the start of each row.

Local resources belong only to the current project or initiative detail page. They are independent from the global resources on the main dashboard.

Assignments connect one local resource to one task in one ISO week. Detail assignments do not use allocation percentages.

## Exports

The detail page can export the current plan:

- `PDF`: opens a printable planning view that can be saved as PDF.
- `CSV`: downloads tabular planning data with epics, tasks, status, weeks, assignments, and notes.
