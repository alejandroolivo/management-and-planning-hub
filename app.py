from __future__ import annotations

import json
import os
import re
import uuid
from copy import deepcopy
from datetime import date
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel, Field


BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
CONFIG_PATH = DATA_DIR / "config.json"
DETAILS_DIR = DATA_DIR / "details"
ALLOWED_PERCENTAGES = {20, 25, 33, 50, 75, 100}
KANBAN_STATUSES = {"todo", "in_progress", "blocked", "completed"}
ID_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*$")


DEFAULT_CONFIG: dict[str, Any] = {
    "settings": {"visible_months": 7},
    "resources": [
        {
            "id": "res_001",
            "name": "Alejandro",
            "role": "Computer Vision Lead",
            "color": "#4f46e5",
            "active": True,
            "order": 1,
        },
        {
            "id": "res_002",
            "name": "Juan Pedro",
            "role": "Data Engineer",
            "color": "#f97316",
            "active": True,
            "order": 2,
        },
    ],
    "projects": [
        {
            "id": "proj_001",
            "name": "American Woodmark",
            "client": "American Woodmark",
            "status": "active",
            "documentation_url": "",
            "color": "#0ea5e9",
            "order": 1,
        }
    ],
    "initiatives": [
        {
            "id": "init_001",
            "name": "Internal AI Trainer",
            "description": "Internal platform initiative",
            "status": "active",
            "color": "#22c55e",
            "order": 1,
        }
    ],
    "allocations": [],
    "kanban_tasks": [],
}


DEFAULT_DETAIL_CONFIG: dict[str, Any] = {
    "settings": {
        "visible_months": 3,
        "start_week": None,
    },
    "resources": [],
    "epics": [],
    "tasks": [],
    "assignments": [],
}


class ResourcePayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(default="", max_length=180)
    color: str = Field(default="#4f46e5", pattern=r"^#[0-9a-fA-F]{6}$")
    active: bool = True
    order: int | None = None


class ProjectPayload(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    client: str = Field(default="", max_length=160)
    status: str = Field(default="active", max_length=40)
    documentation_url: str = Field(default="", max_length=500)
    color: str = Field(default="#0ea5e9", pattern=r"^#[0-9a-fA-F]{6}$")
    order: int | None = None


class InitiativePayload(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=240)
    status: str = Field(default="active", max_length=40)
    color: str = Field(default="#22c55e", pattern=r"^#[0-9a-fA-F]{6}$")
    order: int | None = None


class AllocationPayload(BaseModel):
    type: str = Field(pattern=r"^(project|initiative)$")
    item_id: str
    resource_id: str
    month: str = Field(pattern=r"^\d{4}-\d{2}$")
    percentage: int
    notes: str = Field(default="", max_length=300)


class SettingsPayload(BaseModel):
    visible_months: int = Field(ge=1, le=36)


class KanbanTaskPayload(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=500)
    status: str = Field(default="todo", pattern=r"^(todo|in_progress|blocked|completed)$")
    related_type: str = Field(default="", pattern=r"^(|project|initiative)$")
    related_id: str = Field(default="", max_length=120)
    order: int | None = None


class DetailSettingsPayload(BaseModel):
    visible_months: int = Field(ge=1, le=6)
    start_week: str | None = Field(default=None, pattern=r"^\d{4}-W\d{2}$")


class LocalResourcePayload(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(default="", max_length=180)
    color: str = Field(default="#4f46e5", pattern=r"^#[0-9a-fA-F]{6}$")
    active: bool = True
    order: int | None = None


class EpicPayload(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=300)
    color: str = Field(default="#4f46e5", pattern=r"^#[0-9a-fA-F]{6}$")
    order: int | None = None
    collapsed: bool = False


class TaskPayload(BaseModel):
    epic_id: str
    title: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=300)
    status: str = Field(default="active", max_length=40)
    order: int | None = None


class DetailAssignmentPayload(BaseModel):
    task_id: str
    resource_id: str
    week: str = Field(pattern=r"^\d{4}-W\d{2}$")
    notes: str = Field(default="", max_length=300)


app = FastAPI(title="Team Planning Dashboard")
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
app.mount("/assets", StaticFiles(directory=DATA_DIR / "assets"), name="assets")
templates = Jinja2Templates(directory=BASE_DIR / "templates")


def load_config() -> dict[str, Any]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not CONFIG_PATH.exists():
        save_config(deepcopy(DEFAULT_CONFIG))
    try:
        with CONFIG_PATH.open("r", encoding="utf-8") as file:
            config = json.load(file)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail=f"Invalid JSON config: {exc}") from exc

    return normalize_config(config)


def save_config(config: dict[str, Any]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    temp_path = CONFIG_PATH.with_suffix(".tmp")
    with temp_path.open("w", encoding="utf-8") as file:
        json.dump(config, file, indent=2, ensure_ascii=False)
        file.write("\n")
    os.replace(temp_path, CONFIG_PATH)


def normalize_config(config: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(DEFAULT_CONFIG)
    for key in ["settings", "resources", "projects", "initiatives", "allocations", "kanban_tasks"]:
        if key in config:
            merged[key] = config[key]
    merged["settings"] = {**DEFAULT_CONFIG["settings"], **config.get("settings", {})}
    for collection in ["resources", "projects", "initiatives", "kanban_tasks"]:
        merged[collection] = sorted(merged.get(collection, []), key=lambda item: item.get("order", 9999))
    return merged


def generate_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def validate_id(value: str) -> None:
    if not ID_RE.match(value):
        raise HTTPException(status_code=400, detail="Invalid id format")


def next_order(items: list[dict[str, Any]]) -> int:
    orders = [int(item.get("order", 0)) for item in items]
    return (max(orders) if orders else 0) + 1


def find_item(config: dict[str, Any], collection: str, item_id: str) -> dict[str, Any]:
    validate_id(item_id)
    for item in config[collection]:
        if item["id"] == item_id:
            return item
    raise HTTPException(status_code=404, detail=f"{collection[:-1].title()} not found")


def delete_item(config: dict[str, Any], collection: str, item_id: str) -> dict[str, Any]:
    item = find_item(config, collection, item_id)
    config[collection] = [entry for entry in config[collection] if entry["id"] != item_id]
    if collection == "resources":
        config["allocations"] = [a for a in config["allocations"] if a["resource_id"] != item_id]
    elif collection == "projects":
        config["allocations"] = [
            a for a in config["allocations"] if not (a["type"] == "project" and a["item_id"] == item_id)
        ]
        for task in config.get("kanban_tasks", []):
            if task.get("related_type") == "project" and task.get("related_id") == item_id:
                task["related_type"] = ""
                task["related_id"] = ""
    elif collection == "initiatives":
        config["allocations"] = [
            a for a in config["allocations"] if not (a["type"] == "initiative" and a["item_id"] == item_id)
        ]
        for task in config.get("kanban_tasks", []):
            if task.get("related_type") == "initiative" and task.get("related_id") == item_id:
                task["related_type"] = ""
                task["related_id"] = ""
    return item


def validate_allocation(config: dict[str, Any], payload: AllocationPayload) -> None:
    if payload.percentage not in ALLOWED_PERCENTAGES:
        allowed = ", ".join(str(value) for value in sorted(ALLOWED_PERCENTAGES))
        raise HTTPException(status_code=400, detail=f"Percentage must be one of: {allowed}")

    find_item(config, "resources", payload.resource_id)
    collection = "projects" if payload.type == "project" else "initiatives"
    find_item(config, collection, payload.item_id)


def validate_kanban_task(config: dict[str, Any], payload: KanbanTaskPayload) -> None:
    if payload.status not in KANBAN_STATUSES:
        raise HTTPException(status_code=400, detail="Invalid Kanban status")
    if not payload.related_type and not payload.related_id:
        return
    if not payload.related_type or not payload.related_id:
        raise HTTPException(status_code=400, detail="Related type and related id must be provided together")
    collection = "projects" if payload.related_type == "project" else "initiatives"
    find_item(config, collection, payload.related_id)


def validate_item_type(item_type: str) -> None:
    if item_type not in {"project", "initiative"}:
        raise HTTPException(status_code=400, detail="Item type must be project or initiative")


def get_main_item(config: dict[str, Any], item_type: str, item_id: str) -> dict[str, Any]:
    validate_item_type(item_type)
    collection = "projects" if item_type == "project" else "initiatives"
    return find_item(config, collection, item_id)


def detail_config_path(item_type: str, item_id: str) -> Path:
    validate_item_type(item_type)
    validate_id(item_id)
    folder = "projects" if item_type == "project" else "initiatives"
    return DETAILS_DIR / folder / f"{item_id}.json"


def normalize_detail_config(config: dict[str, Any]) -> dict[str, Any]:
    merged = deepcopy(DEFAULT_DETAIL_CONFIG)
    for key in ["settings", "resources", "epics", "tasks", "assignments"]:
        if key in config:
            merged[key] = config[key]
    merged["settings"] = {**DEFAULT_DETAIL_CONFIG["settings"], **config.get("settings", {})}
    for collection in ["resources", "epics", "tasks"]:
        merged[collection] = sorted(merged.get(collection, []), key=lambda item: item.get("order", 9999))
    return merged


def load_detail_config(item_type: str, item_id: str) -> dict[str, Any]:
    config = load_config()
    get_main_item(config, item_type, item_id)
    path = detail_config_path(item_type, item_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        save_detail_config(item_type, item_id, deepcopy(DEFAULT_DETAIL_CONFIG))
    try:
        with path.open("r", encoding="utf-8") as file:
            detail = json.load(file)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail=f"Invalid detail JSON config: {exc}") from exc
    return normalize_detail_config(detail)


def save_detail_config(item_type: str, item_id: str, detail: dict[str, Any]) -> None:
    path = detail_config_path(item_type, item_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_suffix(".tmp")
    with temp_path.open("w", encoding="utf-8") as file:
        json.dump(detail, file, indent=2, ensure_ascii=False)
        file.write("\n")
    os.replace(temp_path, path)


def find_detail_item(detail: dict[str, Any], collection: str, item_id: str) -> dict[str, Any]:
    validate_id(item_id)
    for item in detail[collection]:
        if item["id"] == item_id:
            return item
    raise HTTPException(status_code=404, detail=f"{collection[:-1].title()} not found")


def validate_task_payload(detail: dict[str, Any], payload: TaskPayload) -> None:
    find_detail_item(detail, "epics", payload.epic_id)


def validate_detail_assignment(detail: dict[str, Any], payload: DetailAssignmentPayload) -> None:
    find_detail_item(detail, "tasks", payload.task_id)
    find_detail_item(detail, "resources", payload.resource_id)


def delete_detail_item(detail: dict[str, Any], collection: str, item_id: str) -> dict[str, Any]:
    item = find_detail_item(detail, collection, item_id)
    detail[collection] = [entry for entry in detail[collection] if entry["id"] != item_id]

    if collection == "resources":
        detail["assignments"] = [entry for entry in detail["assignments"] if entry["resource_id"] != item_id]
    elif collection == "epics":
        task_ids = [entry["id"] for entry in detail["tasks"] if entry["epic_id"] == item_id]
        detail["tasks"] = [entry for entry in detail["tasks"] if entry["epic_id"] != item_id]
        detail["assignments"] = [entry for entry in detail["assignments"] if entry["task_id"] not in task_ids]
    elif collection == "tasks":
        detail["assignments"] = [entry for entry in detail["assignments"] if entry["task_id"] != item_id]

    return item


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"error": exc.detail})


@app.get("/", response_class=HTMLResponse)
async def dashboard(request: Request) -> HTMLResponse:
    return templates.TemplateResponse(
        "index.html",
        {
            "request": request,
            "today": date.today().isoformat(),
        },
    )


@app.get("/projects/{project_id}", response_class=HTMLResponse)
async def project_detail_page(request: Request, project_id: str) -> HTMLResponse:
    config = load_config()
    item = get_main_item(config, "project", project_id)
    load_detail_config("project", project_id)
    return templates.TemplateResponse(
        "detail.html",
        {
            "request": request,
            "item_type": "project",
            "item_id": project_id,
            "item_name": item["name"],
            "item_color": item.get("color", "#0ea5e9"),
            "item_label": "proyecto",
        },
    )


@app.get("/initiatives/{initiative_id}", response_class=HTMLResponse)
async def initiative_detail_page(request: Request, initiative_id: str) -> HTMLResponse:
    config = load_config()
    item = get_main_item(config, "initiative", initiative_id)
    load_detail_config("initiative", initiative_id)
    return templates.TemplateResponse(
        "detail.html",
        {
            "request": request,
            "item_type": "initiative",
            "item_id": initiative_id,
            "item_name": item["name"],
            "item_color": item.get("color", "#22c55e"),
            "item_label": "iniciativa",
        },
    )


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
async def get_config() -> dict[str, Any]:
    config = load_config()
    save_config(config)
    return config


@app.post("/api/resources")
async def create_resource(payload: ResourcePayload) -> dict[str, Any]:
    config = load_config()
    resource = payload.model_dump()
    resource["id"] = generate_id("res")
    resource["order"] = resource["order"] or next_order(config["resources"])
    config["resources"].append(resource)
    save_config(config)
    return resource


@app.put("/api/resources/{resource_id}")
async def update_resource(resource_id: str, payload: ResourcePayload) -> dict[str, Any]:
    config = load_config()
    resource = find_item(config, "resources", resource_id)
    updates = payload.model_dump()
    if updates["order"] is None:
        updates["order"] = resource.get("order", next_order(config["resources"]))
    resource.update(updates)
    save_config(config)
    return resource


@app.delete("/api/resources/{resource_id}")
async def remove_resource(resource_id: str) -> dict[str, Any]:
    config = load_config()
    resource = delete_item(config, "resources", resource_id)
    save_config(config)
    return {"deleted": resource["id"]}


@app.post("/api/projects")
async def create_project(payload: ProjectPayload) -> dict[str, Any]:
    config = load_config()
    project = payload.model_dump()
    project["id"] = generate_id("proj")
    project["order"] = project["order"] or next_order(config["projects"])
    config["projects"].append(project)
    save_config(config)
    return project


@app.put("/api/projects/{project_id}")
async def update_project(project_id: str, payload: ProjectPayload) -> dict[str, Any]:
    config = load_config()
    project = find_item(config, "projects", project_id)
    updates = payload.model_dump()
    if updates["order"] is None:
        updates["order"] = project.get("order", next_order(config["projects"]))
    project.update(updates)
    save_config(config)
    return project


@app.delete("/api/projects/{project_id}")
async def remove_project(project_id: str) -> dict[str, Any]:
    config = load_config()
    project = delete_item(config, "projects", project_id)
    save_config(config)
    return {"deleted": project["id"]}


@app.post("/api/initiatives")
async def create_initiative(payload: InitiativePayload) -> dict[str, Any]:
    config = load_config()
    initiative = payload.model_dump()
    initiative["id"] = generate_id("init")
    initiative["order"] = initiative["order"] or next_order(config["initiatives"])
    config["initiatives"].append(initiative)
    save_config(config)
    return initiative


@app.put("/api/initiatives/{initiative_id}")
async def update_initiative(initiative_id: str, payload: InitiativePayload) -> dict[str, Any]:
    config = load_config()
    initiative = find_item(config, "initiatives", initiative_id)
    updates = payload.model_dump()
    if updates["order"] is None:
        updates["order"] = initiative.get("order", next_order(config["initiatives"]))
    initiative.update(updates)
    save_config(config)
    return initiative


@app.delete("/api/initiatives/{initiative_id}")
async def remove_initiative(initiative_id: str) -> dict[str, Any]:
    config = load_config()
    initiative = delete_item(config, "initiatives", initiative_id)
    save_config(config)
    return {"deleted": initiative["id"]}


@app.post("/api/allocations")
async def create_allocation(payload: AllocationPayload) -> dict[str, Any]:
    config = load_config()
    validate_allocation(config, payload)
    allocation = payload.model_dump()
    allocation["id"] = generate_id("alloc")
    config["allocations"].append(allocation)
    save_config(config)
    return allocation


@app.put("/api/allocations/{allocation_id}")
async def update_allocation(allocation_id: str, payload: AllocationPayload) -> dict[str, Any]:
    config = load_config()
    allocation = find_item(config, "allocations", allocation_id)
    validate_allocation(config, payload)
    allocation.update(payload.model_dump())
    save_config(config)
    return allocation


@app.delete("/api/allocations/{allocation_id}")
async def remove_allocation(allocation_id: str) -> dict[str, Any]:
    config = load_config()
    allocation = delete_item(config, "allocations", allocation_id)
    save_config(config)
    return {"deleted": allocation["id"]}


@app.put("/api/settings")
async def update_settings(payload: SettingsPayload) -> dict[str, Any]:
    config = load_config()
    config["settings"]["visible_months"] = payload.visible_months
    save_config(config)
    return config["settings"]


@app.post("/api/kanban/tasks")
async def create_kanban_task(payload: KanbanTaskPayload) -> dict[str, Any]:
    config = load_config()
    validate_kanban_task(config, payload)
    task = payload.model_dump()
    task["id"] = generate_id("kanban")
    if task["order"] is None:
        sibling_tasks = [entry for entry in config["kanban_tasks"] if entry.get("status") == task["status"]]
        task["order"] = next_order(sibling_tasks)
    config["kanban_tasks"].append(task)
    save_config(config)
    return task


@app.put("/api/kanban/tasks/{task_id}")
async def update_kanban_task(task_id: str, payload: KanbanTaskPayload) -> dict[str, Any]:
    config = load_config()
    task = find_item(config, "kanban_tasks", task_id)
    validate_kanban_task(config, payload)
    updates = payload.model_dump()
    if updates["order"] is None:
        sibling_tasks = [entry for entry in config["kanban_tasks"] if entry.get("status") == updates["status"]]
        updates["order"] = task.get("order", next_order(sibling_tasks))
    task.update(updates)
    save_config(config)
    return task


@app.delete("/api/kanban/tasks/{task_id}")
async def remove_kanban_task(task_id: str) -> dict[str, Any]:
    config = load_config()
    task = delete_item(config, "kanban_tasks", task_id)
    save_config(config)
    return {"deleted": task["id"]}


@app.get("/api/details/{item_type}/{item_id}")
async def get_detail_config(item_type: str, item_id: str) -> dict[str, Any]:
    config = load_config()
    item = get_main_item(config, item_type, item_id)
    detail = load_detail_config(item_type, item_id)
    save_detail_config(item_type, item_id, detail)
    return {
        "item_type": item_type,
        "item": item,
        "detail": detail,
    }


@app.put("/api/details/{item_type}/{item_id}/settings")
async def update_detail_settings(item_type: str, item_id: str, payload: DetailSettingsPayload) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    detail["settings"]["visible_months"] = payload.visible_months
    detail["settings"]["start_week"] = payload.start_week
    save_detail_config(item_type, item_id, detail)
    return detail["settings"]


@app.post("/api/details/{item_type}/{item_id}/resources")
async def create_local_resource(item_type: str, item_id: str, payload: LocalResourcePayload) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    resource = payload.model_dump()
    resource["id"] = generate_id("local_res")
    resource["order"] = resource["order"] or next_order(detail["resources"])
    detail["resources"].append(resource)
    save_detail_config(item_type, item_id, detail)
    return resource


@app.put("/api/details/{item_type}/{item_id}/resources/{resource_id}")
async def update_local_resource(
    item_type: str,
    item_id: str,
    resource_id: str,
    payload: LocalResourcePayload,
) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    resource = find_detail_item(detail, "resources", resource_id)
    updates = payload.model_dump()
    if updates["order"] is None:
        updates["order"] = resource.get("order", next_order(detail["resources"]))
    resource.update(updates)
    save_detail_config(item_type, item_id, detail)
    return resource


@app.delete("/api/details/{item_type}/{item_id}/resources/{resource_id}")
async def remove_local_resource(item_type: str, item_id: str, resource_id: str) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    resource = delete_detail_item(detail, "resources", resource_id)
    save_detail_config(item_type, item_id, detail)
    return {"deleted": resource["id"]}


@app.post("/api/details/{item_type}/{item_id}/epics")
async def create_epic(item_type: str, item_id: str, payload: EpicPayload) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    epic = payload.model_dump()
    epic["id"] = generate_id("epic")
    epic["order"] = epic["order"] or next_order(detail["epics"])
    detail["epics"].append(epic)
    save_detail_config(item_type, item_id, detail)
    return epic


@app.put("/api/details/{item_type}/{item_id}/epics/{epic_id}")
async def update_epic(item_type: str, item_id: str, epic_id: str, payload: EpicPayload) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    epic = find_detail_item(detail, "epics", epic_id)
    updates = payload.model_dump()
    if updates["order"] is None:
        updates["order"] = epic.get("order", next_order(detail["epics"]))
    epic.update(updates)
    save_detail_config(item_type, item_id, detail)
    return epic


@app.delete("/api/details/{item_type}/{item_id}/epics/{epic_id}")
async def remove_epic(item_type: str, item_id: str, epic_id: str) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    epic = delete_detail_item(detail, "epics", epic_id)
    save_detail_config(item_type, item_id, detail)
    return {"deleted": epic["id"]}


@app.post("/api/details/{item_type}/{item_id}/tasks")
async def create_task(item_type: str, item_id: str, payload: TaskPayload) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    validate_task_payload(detail, payload)
    task = payload.model_dump()
    task["id"] = generate_id("task")
    sibling_tasks = [entry for entry in detail["tasks"] if entry["epic_id"] == task["epic_id"]]
    task["order"] = task["order"] or next_order(sibling_tasks)
    detail["tasks"].append(task)
    save_detail_config(item_type, item_id, detail)
    return task


@app.put("/api/details/{item_type}/{item_id}/tasks/{task_id}")
async def update_task(item_type: str, item_id: str, task_id: str, payload: TaskPayload) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    task = find_detail_item(detail, "tasks", task_id)
    validate_task_payload(detail, payload)
    updates = payload.model_dump()
    if updates["order"] is None:
        sibling_tasks = [entry for entry in detail["tasks"] if entry["epic_id"] == updates["epic_id"]]
        updates["order"] = task.get("order", next_order(sibling_tasks))
    task.update(updates)
    save_detail_config(item_type, item_id, detail)
    return task


@app.delete("/api/details/{item_type}/{item_id}/tasks/{task_id}")
async def remove_task(item_type: str, item_id: str, task_id: str) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    task = delete_detail_item(detail, "tasks", task_id)
    save_detail_config(item_type, item_id, detail)
    return {"deleted": task["id"]}


@app.post("/api/details/{item_type}/{item_id}/assignments")
async def create_detail_assignment(
    item_type: str,
    item_id: str,
    payload: DetailAssignmentPayload,
) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    validate_detail_assignment(detail, payload)
    assignment = payload.model_dump()
    assignment["id"] = generate_id("assign")
    detail["assignments"].append(assignment)
    save_detail_config(item_type, item_id, detail)
    return assignment


@app.put("/api/details/{item_type}/{item_id}/assignments/{assignment_id}")
async def update_detail_assignment(
    item_type: str,
    item_id: str,
    assignment_id: str,
    payload: DetailAssignmentPayload,
) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    assignment = find_detail_item(detail, "assignments", assignment_id)
    validate_detail_assignment(detail, payload)
    assignment.update(payload.model_dump())
    save_detail_config(item_type, item_id, detail)
    return assignment


@app.delete("/api/details/{item_type}/{item_id}/assignments/{assignment_id}")
async def remove_detail_assignment(item_type: str, item_id: str, assignment_id: str) -> dict[str, Any]:
    detail = load_detail_config(item_type, item_id)
    assignment = delete_detail_item(detail, "assignments", assignment_id)
    save_detail_config(item_type, item_id, detail)
    return {"deleted": assignment["id"]}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=False)
