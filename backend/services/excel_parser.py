import json
from pathlib import Path
from typing import Any, Dict, List

import pandas as pd

# Direct absolute path — no config dependency
BASE_DIR = Path(__file__).resolve().parent.parent  # = backend/
EXCEL_PATH = BASE_DIR / "suivi_sections_1.xlsx"
CRITERIA_OVERRIDES_PATH = BASE_DIR / "data" / "criteria_overrides.json"

SHEET_MAP = {
    "PS-1":      "PS — Niveau 1",
    "PS-2":      "PS — Niveau 2",
    "PS-3":      "PS — Niveau 3",
    "MS-1":      "MS — Niveau 1",
    "MS-2":      "MS — Niveau 2",
    "MS-3":      "MS — Niveau 3",
    "GS-1":      "GS — Niveau 1",
    "GS-FINALE": "GS — Finale Formation",
}

SPECIALIZATION_KEYWORDS = {
    "Chocolat":    ["CHOCOLAT", "CHOCOLATE"],
    "Faux bijoux": ["BIJOUX", "BIJOU", "PERLE"],
    "Pâtisserie":  ["PATISSERIE", "PÂTISSERIE", "MOULE", "FOUET",
                    "BATTEUR", "RECETTE", "BALANCE", "CERCLE", "COLORANT"],
}

def _clean(text: str) -> str:
    if not isinstance(text, str):
        return ""
    return text.strip().lstrip("•").strip()

def _is_section_header(text: str) -> bool:
    t = text.strip()
    return t.startswith("▌") or t.startswith("■") or t.startswith("●")

def _detect_specialization(criterion: str) -> str | None:
    upper = criterion.upper()
    for spec, keywords in SPECIALIZATION_KEYWORDS.items():
        if any(kw in upper for kw in keywords):
            return spec
    return None


def _coerce_target_score(value: Any) -> int | None:
    if value is None:
        return None

    try:
        target = int(float(str(value)))
    except (ValueError, TypeError):
        return None

    if 1 <= target <= 5:
        return target
    return None


def _build_criterion_payload(
    class_key: str,
    criterion_id: int,
    criterion: str,
    category: str,
    target_score: int,
) -> Dict[str, Any]:
    cleaned_criterion = _clean(criterion)
    cleaned_category = _clean(category) or "Général"

    return {
        "id": int(criterion_id),
        "criterion": cleaned_criterion,
        "category": cleaned_category,
        "target_score": int(target_score),
        "weight": int(target_score),
        "specialization": _detect_specialization(cleaned_criterion) if class_key == "GS-FINALE" else None,
    }


def _normalize_criteria(criteria: List[Dict[str, Any]], class_key: str) -> List[Dict[str, Any]]:
    normalized = []
    used_ids = set()
    next_available_id = 1

    for entry in criteria or []:
        criterion = _clean(entry.get("criterion", ""))
        category = _clean(entry.get("category", "")) or "Général"
        target_score = _coerce_target_score(entry.get("target_score", entry.get("weight")))

        if not criterion or target_score is None:
            continue

        criterion_id = None
        try:
            parsed_id = int(entry.get("id"))
            if parsed_id > 0 and parsed_id not in used_ids:
                criterion_id = parsed_id
        except (ValueError, TypeError):
            criterion_id = None

        while criterion_id is None:
            if next_available_id not in used_ids:
                criterion_id = next_available_id
            next_available_id += 1

        normalized.append(
            _build_criterion_payload(
                class_key=class_key,
                criterion_id=criterion_id,
                criterion=criterion,
                category=category,
                target_score=target_score,
            )
        )
        used_ids.add(criterion_id)
        next_available_id = max(next_available_id, criterion_id + 1)

    return normalized


def _load_criteria_overrides() -> Dict[str, List[Dict[str, Any]]]:
    if not CRITERIA_OVERRIDES_PATH.exists():
        return {}

    try:
        raw = json.loads(CRITERIA_OVERRIDES_PATH.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[Parser] Error reading criteria overrides: {exc}")
        return {}

    return raw if isinstance(raw, dict) else {}


def _save_criteria_overrides(overrides: Dict[str, List[Dict[str, Any]]]) -> None:
    CRITERIA_OVERRIDES_PATH.parent.mkdir(parents=True, exist_ok=True)
    CRITERIA_OVERRIDES_PATH.write_text(
        json.dumps(overrides, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def _get_override_criteria_for_class(class_key: str) -> List[Dict[str, Any]] | None:
    overrides = _load_criteria_overrides()
    override_criteria = overrides.get(class_key)
    if not isinstance(override_criteria, list):
        return None

    normalized = _normalize_criteria(override_criteria, class_key)
    if not normalized:
        return None

    return normalized


def _read_excel_criteria_for_class(class_key: str) -> List[Dict]:
    sheet_name = SHEET_MAP.get(class_key)
    if not sheet_name:
        print(f"[Parser] Unknown class: {class_key}")
        return []

    if not EXCEL_PATH.exists():
        print(f"[Parser] Excel not found at: {EXCEL_PATH}")
        return []

    try:
        df = pd.read_excel(EXCEL_PATH, sheet_name=sheet_name, header=None)
    except Exception as e:
        print(f"[Parser] Error reading sheet '{sheet_name}': {e}")
        return []

    criteria = []
    current_category = "Général"
    crit_id = 1

    for _, row in df.iterrows():
        raw_text = row.iloc[0]
        raw_weight = row.iloc[1] if len(row) > 1 else None

        text = str(raw_text).strip() if pd.notna(raw_text) else ""
        if not text or text == "nan":
            continue

        # Skip header rows
        if "Compétences" in text and "Critères" in text:
            continue
        if text == sheet_name:
            continue

        # Section header (▌ AUTONOMIE etc.)
        if _is_section_header(text):
            current_category = text.strip().lstrip("▌■●").strip()
            continue

        cleaned = _clean(text)
        if not cleaned:
            continue

        # Parse target score / expected level for the criterion from Excel
        target_score = None
        if pd.notna(raw_weight):
            try:
                w = int(float(str(raw_weight)))
                if 1 <= w <= 5:
                    target_score = w
            except (ValueError, TypeError):
                pass

        # No valid score → treat as sub-category label
        if target_score is None:
            current_category = cleaned
            continue

        criteria.append({
            "id": crit_id,
            "criterion": cleaned,
            "category": current_category,
            "target_score": target_score,
            # Kept temporarily for backward compatibility with any existing consumers.
            "weight": target_score,
            "specialization": _detect_specialization(cleaned) if class_key == "GS-FINALE" else None,
        })
        crit_id += 1

    print(f"[Parser] {len(criteria)} criteria loaded for {class_key}")
    return criteria


def get_criteria_for_class(class_key: str) -> List[Dict]:
    override_criteria = _get_override_criteria_for_class(class_key)
    if override_criteria is not None:
        print(f"[Parser] {len(override_criteria)} custom criteria loaded for {class_key}")
        return override_criteria

    return _read_excel_criteria_for_class(class_key)


def add_criterion_for_class(
    class_key: str,
    criterion: str,
    category: str,
    target_score: int,
) -> List[Dict[str, Any]]:
    current_criteria = get_criteria_for_class(class_key)
    next_id = max((criterion_entry["id"] for criterion_entry in current_criteria), default=0) + 1
    new_entry = _build_criterion_payload(
        class_key=class_key,
        criterion_id=next_id,
        criterion=criterion,
        category=category,
        target_score=target_score,
    )

    if not new_entry["criterion"]:
        raise ValueError("Le texte du critère est obligatoire.")

    overrides = _load_criteria_overrides()
    overrides[class_key] = _normalize_criteria([*current_criteria, new_entry], class_key)
    _save_criteria_overrides(overrides)
    return overrides[class_key]


def update_criterion_for_class(
    class_key: str,
    criterion_id: int,
    criterion: str,
    category: str,
    target_score: int,
) -> List[Dict[str, Any]]:
    current_criteria = get_criteria_for_class(class_key)
    updated = []
    found = False

    for criterion_entry in current_criteria:
        if int(criterion_entry["id"]) == int(criterion_id):
            updated_entry = _build_criterion_payload(
                class_key=class_key,
                criterion_id=int(criterion_id),
                criterion=criterion,
                category=category,
                target_score=target_score,
            )
            if not updated_entry["criterion"]:
                raise ValueError("Le texte du critère est obligatoire.")

            found = True
            updated.append(updated_entry)
            continue

        updated.append(criterion_entry)

    if not found:
        raise KeyError("Critère introuvable.")

    overrides = _load_criteria_overrides()
    overrides[class_key] = _normalize_criteria(updated, class_key)
    _save_criteria_overrides(overrides)
    return overrides[class_key]


def delete_criterion_for_class(class_key: str, criterion_id: int) -> List[Dict[str, Any]]:
    current_criteria = get_criteria_for_class(class_key)
    if len(current_criteria) <= 1:
        raise ValueError("Impossible de supprimer le dernier critère de cette classe.")

    remaining = [
        criterion_entry
        for criterion_entry in current_criteria
        if int(criterion_entry["id"]) != int(criterion_id)
    ]

    if len(remaining) == len(current_criteria):
        raise KeyError("Critère introuvable.")

    overrides = _load_criteria_overrides()
    overrides[class_key] = _normalize_criteria(remaining, class_key)
    _save_criteria_overrides(overrides)
    return overrides[class_key]


def get_all_classes_criteria() -> Dict[str, List[Dict]]:
    return {k: get_criteria_for_class(k) for k in SHEET_MAP.keys()}
