from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles

from config import settings
from routers import ai_chat, enseignates, eval, students
from services.persistence import bootstrap_database


app = FastAPI(
    title=settings.app_name,
    description="Educational Evaluation Platform MVP",
    version="1.0.0",
)

settings.uploads_path.mkdir(parents=True, exist_ok=True)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(students.router)
app.include_router(eval.router)
app.include_router(ai_chat.router)
app.include_router(enseignates.router)
app.mount("/uploads", StaticFiles(directory=str(settings.uploads_path)), name="uploads")


@app.on_event("startup")
def startup() -> None:
    bootstrap_database()


@app.get("/")
def root():
    return {"status": "ok", "app": settings.app_name}


@app.get("/health")
def health():
    return {"status": "healthy"}


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)
