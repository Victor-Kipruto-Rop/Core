from fastapi import APIRouter

from .endpoints import (
    audit_logs,
    auth,
    connector_operations,
    connectors,
    data_sources,
    datasets,
    memberships,
    pipeline_runs,
    pipeline_schedules,
    pipeline_triggers,
    pipelines,
    processing,
    security,
    storage,
    users,
    workspaces,
)

router = APIRouter(prefix="/api/v1")
router.include_router(workspaces.router)
router.include_router(connectors.router)
router.include_router(connector_operations.router)
router.include_router(data_sources.router)
router.include_router(pipelines.router)
router.include_router(pipeline_schedules.router)
router.include_router(pipeline_triggers.router)
router.include_router(datasets.router)
router.include_router(audit_logs.router)
router.include_router(pipeline_runs.router)
router.include_router(auth.router)
router.include_router(users.router)
router.include_router(security.router)
router.include_router(memberships.router)
router.include_router(memberships.accept_router)
router.include_router(processing.router)
router.include_router(storage.router)
router.include_router(storage.storage_router)
