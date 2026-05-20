import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel
from config import settings
from services.persistence import (
    clear_student_fiche,
    get_student_by_id,
    list_class_keys,
    list_students_by_class,
    upsert_student,
    update_student_fiche,
    update_student_photo,
)

router = APIRouter(prefix="/students", tags=["students"])

ALLOWED_PHOTO_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
}


def _student_asset_dir(student_id: str) -> Path:
    return settings.uploads_path / "students" / student_id


def _remove_existing_file(relative_path: str | None) -> None:
    if not relative_path:
        return

    file_path = settings.uploads_path / relative_path.replace("uploads/", "", 1)
    try:
        resolved = file_path.resolve()
        uploads_root = settings.uploads_path.resolve()
        if uploads_root not in resolved.parents and resolved != uploads_root:
            return
        if resolved.exists() and resolved.is_file():
            resolved.unlink()
    except OSError:
        return


def _save_student_file(student_id: str, upload: UploadFile, prefix: str) -> tuple[str, str]:
    suffix = Path(upload.filename or "").suffix.lower() or ""
    safe_name = f"{prefix}-{uuid.uuid4().hex}{suffix}"
    student_dir = _student_asset_dir(student_id)
    student_dir.mkdir(parents=True, exist_ok=True)
    destination = student_dir / safe_name

    with destination.open("wb") as buffer:
        shutil.copyfileobj(upload.file, buffer)

    relative_path = Path("uploads") / "students" / student_id / safe_name
    return str(relative_path).replace("\\", "/"), upload.filename or safe_name


class AdmittedCandidateRequest(BaseModel):
    student_id: str
    name: str
    class_key: str


@router.get("/classes")
def list_classes():
    return {"classes": list_class_keys()}


@router.get("/class/{class_key}")
def get_students(class_key: str):
    students = list_students_by_class(class_key)
    if not students:
        raise HTTPException(404, f"Class '{class_key}' not found")
    return {"class_key": class_key, "students": students}


@router.get("/{student_id}")
def get_student(student_id: str):
    student = get_student_by_id(student_id)
    if not student:
        raise HTTPException(404, f"Student '{student_id}' not found")
    return student


@router.post("/{student_id}/photo")
async def upload_student_photo(student_id: str, file: UploadFile = File(...)):
    try:
        student = get_student_by_id(student_id)
        if not student:
            raise HTTPException(404, f"Student '{student_id}' not found")

        if (file.content_type or "").lower() not in ALLOWED_PHOTO_TYPES:
            raise HTTPException(400, "Le fichier photo doit être une image JPG, PNG, WEBP ou GIF.")

        relative_path, _ = _save_student_file(student_id, file, "photo")
        _remove_existing_file(student.get("photoPath"))

        updated_student = update_student_photo(student_id, relative_path)
        if not updated_student:
            raise HTTPException(404, f"Student '{student_id}' not found")
        return {"student": updated_student}
    finally:
        await file.close()


@router.post("/{student_id}/fiche")
async def upload_student_fiche(student_id: str, file: UploadFile = File(...)):
    try:
        student = get_student_by_id(student_id)
        if not student:
            raise HTTPException(404, f"Student '{student_id}' not found")

        relative_path, original_name = _save_student_file(student_id, file, "fiche")
        _remove_existing_file(student.get("fichePath"))

        updated_student = update_student_fiche(student_id, relative_path, original_name)
        if not updated_student:
            raise HTTPException(404, f"Student '{student_id}' not found")
        return {"student": updated_student}
    finally:
        await file.close()


@router.delete("/{student_id}/fiche")
def delete_student_fiche(student_id: str):
    student = get_student_by_id(student_id)
    if not student:
        raise HTTPException(404, f"Student '{student_id}' not found")

    _remove_existing_file(student.get("fichePath"))
    updated_student = clear_student_fiche(student_id)
    if not updated_student:
        raise HTTPException(404, f"Student '{student_id}' not found")
    return {"student": updated_student}


@router.post("/admitted-candidate")
def create_or_update_admitted_candidate(req: AdmittedCandidateRequest):
    try:
        student = upsert_student(
            student_id=req.student_id,
            name=req.name,
            class_key=req.class_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {"student": student}
