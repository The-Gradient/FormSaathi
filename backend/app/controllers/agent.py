from fastapi import APIRouter, UploadFile, status

from app.controllers.dependencies import ClientIp, LLMDep, RedisDep, SettingsDep
from app.models.agent import FormAgent
from app.models.limits import ensure_budget, use_daily_quota
from app.models.notification_jobs import cache_key, enqueue
from app.models.pdf_text import check_upload
from app.models.readings import ReadingStore
from app.models.sessions import Session, SessionStore
from app.views.agent import ResultsRequest, RunRequest, SessionCreated, SessionView, TurnView

router = APIRouter(prefix="/agent", tags=["form agent"])


@router.post("/sessions", status_code=status.HTTP_202_ACCEPTED)
async def create_session(
    notification: UploadFile, redis: RedisDep, settings: SettingsDep, _: LLMDep, ip: ClientIp
) -> SessionCreated:
    """Takes a notification PDF. Only the first upload of each one is read, in the background."""
    data = await notification.read(settings.max_pdf_mb * 1024 * 1024 + 1)
    check_upload(data, settings.max_pdf_mb)
    document = cache_key(data, settings)
    readings = ReadingStore(redis, settings.retention_days)
    # Sharing an earlier reading costs nothing, so it does not count towards the daily limits.
    if not await readings.criteria(document) and await readings.claim(document):
        try:
            await ensure_budget(redis, settings)
            await use_daily_quota(
                redis,
                "pdf",
                ip,
                settings.pdfs_per_day,
                f"You can add {settings.pdfs_per_day} new notifications a day. Try again tomorrow.",
            )
            await enqueue(redis, document, data)
        except BaseException:
            await readings.release(document)
            raise
    session = Session(document=document)
    await SessionStore(redis, settings.retention_days).save(session)
    return SessionCreated(session_id=session.id)


@router.get("/sessions/{session_id}")
async def get_session(session_id: str, redis: RedisDep, settings: SettingsDep) -> SessionView:
    return SessionView.render(await SessionStore(redis, settings.retention_days).load(session_id))


@router.post("/sessions/{session_id}/run")
async def run_agent(
    session_id: str,
    body: RunRequest,
    redis: RedisDep,
    settings: SettingsDep,
    llm: LLMDep,
    ip: ClientIp,
) -> TurnView:
    """Starts the agent on the applicant's files, given their measurements and confirmed rules."""
    store = SessionStore(redis, settings.retention_days)
    async with store.locked(session_id) as session:
        message = await FormAgent(redis, settings, llm, ip).start(session, body.work())
        await store.save(session)
        return TurnView.render(session, message)


@router.post("/sessions/{session_id}/results")
async def send_results(
    session_id: str,
    body: ResultsRequest,
    redis: RedisDep,
    settings: SettingsDep,
    llm: LLMDep,
    ip: ClientIp,
) -> TurnView:
    """Takes the outcome of the tool calls the browser ran, and returns what to do next."""
    store = SessionStore(redis, settings.retention_days)
    async with store.locked(session_id) as session:
        results = {item.call_id: item.facts or item.error or "" for item in body.results}
        message = await FormAgent(redis, settings, llm, ip).resume(session, results)
        await store.save(session)
        return TurnView.render(session, message)
