from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from config import settings
from services.persistence import (
    authenticate_presidente,
    create_enseignante,
    create_presidente_reset_token,
    get_enseignante_by_id,
    list_niveaux as list_niveaux_from_store,
    get_presidente_access,
    get_presidente_reset_token_status,
    list_enseignantes as list_enseignantes_from_store,
    list_direction_access,
    update_enseignante,
    reset_presidente_password,
    update_direction_access_code,
    update_enseignante_access_code,
    update_presidente_password,
)

router = APIRouter(prefix="/enseignantes", tags=["enseignantes"])


class AccessCodeUpdateRequest(BaseModel):
    access_code: str = Field(min_length=1, max_length=64)


class PresidenteLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class PresidentePasswordUpdateRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class PresidenteResetRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class PresidenteResetPasswordRequest(BaseModel):
    token: str = Field(min_length=1, max_length=255)
    new_password: str = Field(min_length=8, max_length=128)


class TeacherUpsertRequest(BaseModel):
    nom: str = Field(min_length=3, max_length=120)
    niveau_id: str = Field(min_length=1, max_length=64)
    access_code: str | None = Field(default=None, max_length=64)


@router.get("/")
def list_enseignantes():
    return list_enseignantes_from_store()


@router.get("/niveaux")
def list_niveaux():
    return {"niveaux": list_niveaux_from_store()}


@router.post("/")
def create_teacher(payload: TeacherUpsertRequest):
    try:
        return create_enseignante(payload.nom, payload.niveau_id, payload.access_code)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/access-directory")
def get_access_directory():
    return {
        "enseignantes": list_enseignantes_from_store(),
        "direction": list_direction_access(),
        "presidente": get_presidente_access(),
    }


@router.post("/presidente/login")
def login_presidente(payload: PresidenteLoginRequest):
    presidente = authenticate_presidente(payload.email, payload.password)
    if not presidente:
        raise HTTPException(401, "Adresse mail ou mot de passe incorrect.")
    return presidente


@router.put("/presidente/password")
def change_presidente_password(payload: PresidentePasswordUpdateRequest):
    try:
        return update_presidente_password(payload.new_password)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/presidente/request-reset")
def request_presidente_reset(payload: PresidenteResetRequest):
    reset_info = create_presidente_reset_token(payload.email)
    response = {
        "email": get_presidente_access()["email"],
    }
    if reset_info:
        response["message"] = (
            "Aucun envoi d'email n'est configuré sur cette application. "
            "Le lien de réinitialisation a été généré dans l'application. "
            "Ouvrez le lien affiché ci-dessous."
        )
        response["preview_token"] = reset_info["token"]
        response["expires_at"] = reset_info["expires_at"]
    else:
        response["message"] = "Aucune demande de réinitialisation n'a pu être créée pour cette adresse."
    return response


@router.get("/presidente/reset-token/{token}")
def get_presidente_reset_status(token: str):
    return get_presidente_reset_token_status(token)


@router.post("/presidente/reset-password")
def submit_presidente_reset_password(payload: PresidenteResetPasswordRequest):
    try:
        success = reset_presidente_password(payload.token, payload.new_password)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    if not success:
        raise HTTPException(400, "Le lien de réinitialisation est invalide ou expiré.")
    return {"success": True}


@router.put("/{ens_id}/access-code")
def update_teacher_access_code(ens_id: str, payload: AccessCodeUpdateRequest):
    try:
        enseignante = update_enseignante_access_code(ens_id, payload.access_code)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    if not enseignante:
        raise HTTPException(404, "Enseignante non trouvée")
    return enseignante


@router.put("/direction/{direction_id}/access-code")
def update_direction_code(direction_id: str, payload: AccessCodeUpdateRequest):
    try:
        direction_entry = update_direction_access_code(direction_id, payload.access_code)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    if not direction_entry:
        raise HTTPException(404, "Profil de direction introuvable")
    return direction_entry


@router.put("/{ens_id}")
def update_teacher(ens_id: str, payload: TeacherUpsertRequest):
    try:
        enseignante = update_enseignante(
            ens_id,
            payload.nom,
            payload.niveau_id,
            payload.access_code,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc

    if not enseignante:
        raise HTTPException(404, "Enseignante non trouvée")
    return enseignante


@router.get("/{ens_id}")
def get_enseignante(ens_id: str):
    e = get_enseignante_by_id(ens_id)
    if not e:
        raise HTTPException(404, "Enseignante non trouvée")
    return e
