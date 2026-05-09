import asyncio
import json
import re
import unicodedata
from datetime import datetime
from typing import Dict, List

import httpx

from config import settings
from services.persistence import list_all_students, list_student_evaluation_history
from services.scoring import compute_weighted_score


_PLACEHOLDER_API_KEYS = {"", "your_groq_api_key_here"}
_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}

_SCORE_LABELS = {
    1: "très insuffisant",
    2: "insuffisant",
    3: "moyen",
    4: "bon",
    5: "excellent",
}

_CHART_FEW_SHOT_PROMPT = """Few-shot — Interprétation graphique
Voici des exemples de bonnes réponses. Reproduis exactement ce format.

---

EXEMPLE 1 :
Données : Bilel Zouari | 60% | moyenne 3,0/5 | seuil 3,0/5 |
fort : Comportement | faible : Calcul

Réponse :

## Lecture du profil
Profil déséquilibré : l'élève excelle dans certains domaines mais rencontre des difficultés importantes dans d'autres.

## Forces / Fragilités
| Point fort | Point fragile |
|------------|---------------|
| Comportement & discipline — règles intériorisées, autonomie stable | Calcul — procédures non automatisées, erreurs récurrentes |

## Verdict
Le seuil global est atteint, mais le calcul reste le point de vigilance
prioritaire pour consolider la validation.

---

EXEMPLE 2 :
Données : Sara Mejri | 45% | moyenne 2,25/5 | seuil 3,0/5 |
fort : Lecture | faible : Production écrite

Réponse :

## Lecture du profil
Profil déséquilibré : la compréhension est acquise mais la production
reste très fragile.

## Forces / Fragilités
| Point fort | Point fragile |
|------------|---------------|
| Lecture — décodage fluide, compréhension littérale solide | Production écrite — structure absente, lexique insuffisant |

## Verdict
Le seuil n'est pas atteint. La production écrite bloque la progression
globale et nécessite une intervention immédiate.

---

EXEMPLE 3 :
Données : Yassine Ben Ali | 80% | moyenne 4,0/5 | seuil 3,0/5 |
fort : Numération | faible : Géométrie

Réponse :

## Lecture du profil
Profil solide , avec un léger creux localisé en géométrie.

## Forces / Fragilités
| Point fort | Point fragile |
|------------|---------------|
| Numération — concepts bien installés, rapides à mobiliser | Géométrie — repères spatiaux à consolider, vocabulaire imprécis |

## Verdict
Le seuil est largement atteint. La géométrie est à surveiller
sans urgence — un travail régulier suffit.

---
"""

_REPORT_FEW_SHOT_PROMPT = """Few-shot — Rapport IA
Voici des exemples de bonnes réponses. Reproduis exactement ce format.

---

EXEMPLE 1 :
Données : Bilel Zouari | 60% | 3,0/5 | 9/15 critères |
fort : Comportement | faible : Calcul

Réponse :

## Signal différentiel
Bilel obtient 60%, avec un profil typique : il maîtrise bien les tâches répétitives et les routines, ce qui est un vrai point d'appui. Les difficultés apparaissent uniquement sur les tâches abstraites, qui nécessitent un accompagnement plus ciblé

## Levier pédagogique
Sa discipline en classe est un point d'entrée direct : encadrer
les exercices de calcul dans une routine structurée et répétitive
exploite exactement ce qui fonctionne chez lui.

## Plan d'action
[PRIORITÉ HAUTE] Calcul : 2 séances/semaine en manipulation
concrète avec matériel (jetons, ardoise), 15 min max.
[LEVIER FORT] Intégrer le calcul dans les rituels de classe
où Bilel est à l'aise (appel, date, météo chiffrée).
[À SUIVRE] Réévaluation sur les critères calcul à 4 semaines.

## Projection chiffrée
Si le calcul progresse d'un niveau en 4 semaines, le score
passe de 60% à 68% avec 11/15 critères validés.

---

EXEMPLE 2 :
Données : Sara Mejri | 45% | 2,25/5 | 6/15 critères |
fort : Lecture | faible : Production écrite

Réponse :

## Signal différentiel
45% avec une lecture solide indique que Sara comprend mais ne
restitue pas. Le blocage est expressif, pas cognitif —
elle a les idées, pas les outils pour les formaliser.

## Levier pédagogique
Partir de textes qu'elle a lus et compris pour initier la
production : reformuler à l'oral d'abord, puis à l'écrit.
La lecture devient le tremplin, pas un domaine séparé.

## Plan d'action
[PRIORITÉ HAUTE] Production écrite : dictée à l'adulte
3x/semaine pour séparer l'idée de la contrainte graphique.
[LEVIER FORT] Utiliser ses lectures favorites comme modèles
de structure de phrase.
[À SUIVRE] Évaluation de la longueur et cohérence des
productions à 3 semaines.

## Projection chiffrée
Une progression d'un niveau en production écrite porterait
le score de 45% à 53% avec 8/15 critères validés en 3 semaines.

---

EXEMPLE 3 :
Données : Yassine Ben Ali | 80% | 4,0/5 | 13/15 critères |
fort : Numération | faible : Géométrie

Réponse :

## Signal différentiel
80% avec seulement 2 critères non validés indique un profil
quasi consolidé. La géométrie n'est pas une faiblesse profonde —
c'est un domaine moins exposé, pas encore automatisé.

## Levier pédagogique
Yassine manipule bien les nombres — introduire la géométrie
via des mesures et des calculs de périmètre exploite
directement ce qui est déjà solide.

## Plan d'action
[À SUIVRE] Géométrie : 1 activité/semaine avec règle et
compas, centrée sur le vocabulaire spatial.
[LEVIER FORT] Relier chaque figure géométrique à une
situation numérique (périmètre, quadrillage).
[À SUIVRE] Vérification des 2 critères restants à 6 semaines.

## Projection chiffrée
Un gain d'un niveau en géométrie en 6 semaines porterait
Yassine à 87% avec 15/15 critères validés.

---
"""


def _normalized_api_key() -> str:
    return settings.groq_api_key.strip()


def _normalized_model_name() -> str:
    return settings.groq_model.strip()


def _use_compact_prompting() -> bool:
    host = settings.groq_api_url.strip().lower()
    return "localhost" in host or "127.0.0.1" in host


class _GroqRequestError(ValueError):
    def __init__(self, message: str, *, can_fallback_model: bool = False):
        super().__init__(message)
        self.can_fallback_model = can_fallback_model


def _model_candidates() -> List[str]:
    candidates = [_normalized_model_name(), "llama-3.3-70b-versatile"]
    unique_candidates: List[str] = []
    for candidate in candidates:
        if candidate and candidate not in unique_candidates:
            unique_candidates.append(candidate)
    return unique_candidates


def _build_headers() -> Dict[str, str]:
    return {
        "Authorization": f"Bearer {_normalized_api_key()}",
        "Content-Type": "application/json",
    }


def _build_payload(
    model: str,
    system_prompt: str,
    user_message: str,
    *,
    temperature: float = 0.7,
    num_predict: int = 1200,
) -> Dict:
    return {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
        "temperature": temperature,
        "max_tokens": num_predict,
        "stream": True,
    }


def _extract_error_text(response: httpx.Response) -> str:
    try:
        data = response.json()
    except ValueError:
        return response.text[:300]

    if isinstance(data, dict):
        return str(data.get("error") or data.get("message") or response.text[:300])
    return response.text[:300]


def _coerce_text(value) -> str:
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, list):
        parts = [_coerce_text(item) for item in value]
        return "\n".join(part for part in parts if part).strip()
    if isinstance(value, dict):
        for key in ("text", "content", "response", "output_text", "value"):
            text = _coerce_text(value.get(key))
            if text:
                return text
        return ""
    return ""


def _extract_response_text(data: Dict) -> str:
    if not isinstance(data, dict):
        return ""

    message = data.get("message")
    if isinstance(message, dict):
        text = _coerce_text(message.get("content"))
        if text:
            return text
        text = _coerce_text(message.get("text"))
        if text:
            return text

    for key in ("response", "content", "output_text", "text"):
        text = _coerce_text(data.get(key))
        if text:
            return text

    choices = data.get("choices")
    if isinstance(choices, list):
        for choice in choices:
            if not isinstance(choice, dict):
                continue
            text = _coerce_text(choice.get("text"))
            if text:
                return text
            choice_message = choice.get("message")
            if isinstance(choice_message, dict):
                text = _coerce_text(choice_message.get("content"))
                if text:
                    return text
            delta = choice.get("delta")
            if isinstance(delta, dict):
                text = _coerce_text(delta.get("content"))
                if text:
                    return text

    output = data.get("output")
    text = _coerce_text(output)
    if text:
        return text

    return ""


def _is_model_resolution_error(status_code: int, error_text: str) -> bool:
    normalized = error_text.lower()
    if status_code == 404:
        return True
    return status_code == 400 and "model" in normalized


async def _sleep_before_retry(attempt: int) -> None:
    delay = settings.groq_retry_backoff_seconds * attempt
    await asyncio.sleep(delay)


async def _extract_stream_error_text(response: httpx.Response) -> str:
    raw_body = await response.aread()
    if not raw_body:
        return ""

    try:
        data = json.loads(raw_body)
    except ValueError:
        return raw_body.decode("utf-8", errors="ignore")[:300]

    if isinstance(data, dict):
        error = data.get("error")
        if isinstance(error, dict):
            return str(error.get("message") or error.get("type") or data)[:300]
        return str(error or data.get("message") or data)[:300]

    return str(data)[:300]


def _extract_stream_delta_text(data: Dict) -> str:
    choices = data.get("choices")
    if not isinstance(choices, list):
        return ""

    parts: List[str] = []
    for choice in choices:
        if not isinstance(choice, dict):
            continue
        delta = choice.get("delta")
        if not isinstance(delta, dict):
            continue
        content = delta.get("content")
        if isinstance(content, str):
            parts.append(content)
    return "".join(parts)


async def _read_streamed_completion(response: httpx.Response) -> str:
    parts: List[str] = []

    async for line in response.aiter_lines():
        if not line:
            continue
        if not line.startswith("data:"):
            continue

        payload = line[5:].strip()
        if not payload or payload == "[DONE]":
            if payload == "[DONE]":
                break
            continue

        try:
            data = json.loads(payload)
        except ValueError:
            continue

        delta_text = _extract_stream_delta_text(data)
        if delta_text:
            parts.append(delta_text)

    return "".join(parts).strip()


async def _call_groq_model(
    model: str,
    system_prompt: str,
    user_message: str,
    *,
    temperature: float = 0.7,
    num_predict: int = 1200,
) -> str:
    payload = _build_payload(
        model,
        system_prompt,
        user_message,
        temperature=temperature,
        num_predict=num_predict,
    )
    timeout = settings.groq_timeout_seconds

    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(1, settings.groq_max_retries + 1):
            try:
                async with client.stream(
                    "POST",
                    settings.groq_api_url,
                    json=payload,
                    headers=_build_headers(),
                ) as response:
                    if response.status_code >= 400:
                        error_text = await _extract_stream_error_text(response)

                        if (
                            response.status_code in _RETRYABLE_STATUS_CODES
                            and attempt < settings.groq_max_retries
                        ):
                            await _sleep_before_retry(attempt)
                            continue

                        if response.status_code == 401:
                            raise _GroqRequestError(
                                "Cle API invalide (401). Verifiez GROQ_API_KEY dans backend/.env"
                            )
                        if response.status_code == 429:
                            raise _GroqRequestError(
                                "Limite de requetes Groq atteinte (429). Reessayez dans quelques secondes."
                            )
                        if _is_model_resolution_error(response.status_code, error_text):
                            raise _GroqRequestError(
                                f"Modele Groq indisponible ({model}).",
                                can_fallback_model=True,
                            )

                        raise _GroqRequestError(
                            f"Erreur Groq ({response.status_code}) : {error_text}"
                        )

                    content = await _read_streamed_completion(response)
                    if content:
                        return content

                    raise _GroqRequestError("Reponse Groq vide.")
            except httpx.TimeoutException as exc:
                if attempt < settings.groq_max_retries:
                    await _sleep_before_retry(attempt)
                    continue
                raise _GroqRequestError(
                    f"Timeout : Groq n'a pas repondu en {timeout:.0f} secondes."
                ) from exc
            except httpx.HTTPError as exc:
                if attempt < settings.groq_max_retries:
                    await _sleep_before_retry(attempt)
                    continue
                raise _GroqRequestError(
                    f"Erreur reseau Groq : {str(exc)}"
                ) from exc

    raise _GroqRequestError("Erreur Groq inattendue apres plusieurs tentatives.")


async def _call_groq(
    system_prompt: str,
    user_message: str,
    *,
    temperature: float = 0.7,
    num_predict: int = 1200,
) -> str:
    if _normalized_api_key() in _PLACEHOLDER_API_KEYS:
        return "⚠ Cle API Groq non configuree. Ajoutez GROQ_API_KEY dans backend/.env"

    last_error: _GroqRequestError | None = None
    tried_models: List[str] = []

    for model in _model_candidates():
        tried_models.append(model)
        try:
            return await _call_groq_model(
                model,
                system_prompt,
                user_message,
                temperature=temperature,
                num_predict=num_predict,
            )
        except _GroqRequestError as exc:
            last_error = exc
            if exc.can_fallback_model:
                continue
            raise ValueError(str(exc)) from exc

    tried_models_text = ", ".join(tried_models)
    raise ValueError(
        "Aucun modele Groq compatible n'est disponible pour cette integration. "
        f"Modeles testes : {tried_models_text}. "
        "Definissez GROQ_MODEL dans backend/.env si vous souhaitez utiliser un autre identifiant."
    ) from last_error


def _sorted_categories(result: Dict) -> List[tuple[str, Dict]]:
    by_category = result.get("by_category") or {}
    return sorted(
        by_category.items(),
        key=lambda item: item[1].get("avg", 0),
        reverse=True,
    )


def _strength_categories(result: Dict) -> List[str]:
    sorted_categories = _sorted_categories(result)
    strong = [cat for cat, vals in sorted_categories if vals.get("avg", 0) >= 4]
    return strong or [cat for cat, _ in sorted_categories[:2]]


def _support_categories(result: Dict) -> List[str]:
    sorted_categories = _sorted_categories(result)
    support = [cat for cat, vals in sorted_categories if vals.get("avg", 0) < 3]
    return support


def _category_extremes(result: Dict) -> tuple[tuple[str, Dict], tuple[str, Dict]]:
    sorted_categories = _sorted_categories(result)
    if not sorted_categories:
        empty = ("aucun domaine", {"avg": 0.0, "required_avg": 0.0})
        return empty, empty

    strongest = sorted_categories[0]
    weakest = min(sorted_categories, key=lambda item: item[1].get("avg", 0))
    return strongest, weakest


def _profile_label(strongest_avg: float, weakest_avg: float) -> str:
    gap = strongest_avg - weakest_avg
    if gap >= 1.0:
        return "heterogene"
    if gap <= 0.4:
        return "homogene"
    return "partiellement heterogene"


def _projection_delay_weeks(weakest_avg: float) -> int:
    if weakest_avg < 2:
        return 8
    if weakest_avg < 3:
        return 6
    return 4


def _project_weakest_domain_progress(
    criteria: List[Dict],
    scores: Dict[int, int],
    weakest_category: str,
) -> Dict:
    normalized_scores: Dict[int, int] = {}
    for raw_key, raw_value in scores.items():
        try:
            cid = int(raw_key)
            score = int(raw_value or 0)
        except (TypeError, ValueError):
            continue
        normalized_scores[cid] = max(0, min(5, score))

    for crit in criteria:
        if crit.get("category") != weakest_category:
            continue
        cid = int(crit["id"])
        normalized_scores[cid] = min(5, normalized_scores.get(cid, 0) + 1)

    return compute_weighted_score(normalized_scores, criteria)


def _format_list(items: List[str]) -> str:
    clean_items = [item for item in items if item]
    if not clean_items:
        return "aucun domaine specifique"
    if len(clean_items) == 1:
        return clean_items[0]
    if len(clean_items) == 2:
        return f"{clean_items[0]} et {clean_items[1]}"
    return ", ".join(clean_items[:-1]) + f" et {clean_items[-1]}"


def _fallback_student_report(
    student: Dict,
    result: Dict,
    criteria: List[Dict],
    scores: Dict[int, int],
) -> str:
    strongest, weakest = _category_extremes(result)
    strongest_name, strongest_vals = strongest
    weakest_name, weakest_vals = weakest
    strongest_avg = float(strongest_vals.get("avg", 0))
    weakest_avg = float(weakest_vals.get("avg", 0))
    profile = _profile_label(strongest_avg, weakest_avg)
    projection = _project_weakest_domain_progress(criteria, scores, weakest_name)
    delay_weeks = _projection_delay_weeks(weakest_avg)

    return (
        "## Signal différentiel\n"
        f"Le score global de {student['name']} masque un profil {profile} : {strongest_name} est solide ({strongest_avg:.1f}/5) alors que {weakest_name} reste critique ({weakest_avg:.1f}/5). "
        f"La vraie lecture du radar est l'ecart de {strongest_avg - weakest_avg:.1f} point entre les deux domaines.\n\n"
        "## Levier pédagogique\n"
        f"Utiliser {strongest_name} comme contexte d'entree pour travailler {weakest_name} permet de transferer une routine deja stable vers la zone faible. "
        "L'enjeu est de reutiliser le meme format de consigne, pas de changer d'objectif.\n\n"
        "## Plan d'action\n"
        f"- [PRIORITÉ HAUTE] 2 taches ciblees sur {weakest_name}, 3 fois par semaine, avec controle de 1 critere sensible tous les 7 jours.\n"
        f"- [LEVIER FORT] Reprendre un support reussi de {strongest_name} dans 1 activite croisee a chaque seance pendant {delay_weeks} semaines.\n"
        f"- [À SUIVRE] Reevaluer {weakest_name} a J+{delay_weeks * 7} et comparer criteres valides / seuil attendu.\n\n"
        "## Projection chiffrée\n"
        f"Si {weakest_name} progresse de +1 niveau, le score global estime monte a {projection['percentage']:.1f}% avec {projection['criteria_met']}/{projection['criteria_count']} criteres valides en {delay_weeks} semaines."
    )


def _fallback_chart_explanation(
    student_name: str,
    categories: List[str],
    scores: List[float],
    result: Dict,
) -> str:
    strongest, weakest = _category_extremes(result)
    strongest_name, strongest_vals = strongest
    weakest_name, weakest_vals = weakest
    strongest_avg = float(strongest_vals.get("avg", 0))
    weakest_avg = float(weakest_vals.get("avg", 0))
    profile = _profile_label(strongest_avg, weakest_avg)
    strongest_met = strongest_vals.get("criteria_met", 0)
    strongest_count = strongest_vals.get("criteria_count", 0)
    weakest_met = weakest_vals.get("criteria_met", 0)
    weakest_count = weakest_vals.get("criteria_count", 0)
    threshold_status = (
        "Le seuil attendu est atteint"
        if result.get("promotion_eligible")
        else "Le seuil attendu n'est pas atteint"
    )

    return (
        "## Lecture du profil\n"
        f"Le profil de {student_name} est {profile}, avec un contraste net entre les domaines observés.\n\n"
        "## Forces / Fragilités\n"
        "| Point fort | Point fragile |\n"
        "|------------|---------------|\n"
        f"| {strongest_name} — {strongest_met}/{strongest_count} critères au niveau attendu | {weakest_name} — {weakest_count - weakest_met} critères encore sous le seuil |\n\n"
        "## Verdict\n"
        f"{threshold_status} et la surveillance prioritaire porte sur {weakest_name}."
    )


def _fallback_class_summary(
    class_key: str,
    ranked_results: List[Dict],
    mode: str,
) -> str:
    if not ranked_results:
        return f"Mode hors ligne : aucune donnee exploitable pour la classe {class_key}."

    avg = sum(r["result"]["percentage"] for r in ranked_results) / len(ranked_results)
    promotion_count = sum(1 for r in ranked_results if r["result"]["promotion_eligible"])
    below_threshold = [r for r in ranked_results if not r["result"]["promotion_eligible"]]
    strongest = ranked_results[0]

    if mode == "director":
        return (
            "Mode hors ligne : synthese direction generee sans IA distante.\n\n"
            f"Classe {class_key} : moyenne generale de {avg:.1f}%. "
            f"{promotion_count} eleve(s) atteignent les seuils Excel de promotion. "
            f"{len(below_threshold)} eleve(s) restent sous le seuil attendu.\n\n"
            f"L'eleve le mieux classe est {strongest['student']['name']} avec "
            f"{strongest['result']['percentage']:.1f}%.\n\n"
            "Decision suggeree : maintenir un suivi prioritaire des eleves les plus fragiles "
            "et valider les promotions avec attention a l'atteinte des seuils Excel par critere."
        )

    return (
        "Mode hors ligne : synthese educateur generee sans IA distante.\n\n"
        f"La classe {class_key} obtient une moyenne de {avg:.1f}%. "
        f"{promotion_count} eleve(s) atteignent les seuils Excel attendus. "
        f"{len(below_threshold)} eleve(s) necessitent encore un accompagnement renforce pour atteindre le seuil.\n\n"
        "Lecture pedagogique : le groupe semble heterogene, avec des eleves plus autonomes "
        "et d'autres qui ont encore besoin d'etayage dans les apprentissages fondamentaux.\n\n"
        "Pistes d'action : organiser des objectifs par petits groupes, renforcer les reprises "
        "des consignes et proposer des activites de consolidation ciblees pour les eleves en difficulte."
    )


def _fallback_orientation_recommendation(
    student_name: str,
    spec_scores: Dict[str, float],
    recommended: str,
) -> str:
    if not spec_scores or not recommended:
        return (
            "Mode hors ligne : aucune recommandation d'orientation detaillee n'a pu etre generee."
        )

    sorted_scores = sorted(spec_scores.items(), key=lambda item: item[1], reverse=True)
    second_choice = sorted_scores[1][0] if len(sorted_scores) > 1 else None

    text = (
        "Mode hors ligne : recommandation d'orientation generee sans IA distante.\n\n"
        f"La filiere la plus adaptee pour {student_name} semble etre {recommended}, "
        f"car elle obtient le meilleur score ({spec_scores[recommended]:.2f}/5). "
        "Ce resultat suggere que l'eleve y mobilise plus facilement ses acquis actuels."
    )
    if second_choice:
        text += (
            f" La filiere suivante a surveiller est {second_choice} "
            f"avec {spec_scores[second_choice]:.2f}/5."
        )
    return text


def _normalize_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value or "")
    without_accents = "".join(
        char for char in decomposed if not unicodedata.combining(char)
    )
    lowered = without_accents.lower()
    cleaned = re.sub(r"[^a-z0-9\\s-]", " ", lowered)
    return re.sub(r"\\s+", " ", cleaned).strip()


def _parse_chat_context(context: str) -> Dict[str, str]:
    match = re.search(
        r"[ÉE]l[eè]ve:\s*(?P<name>[^,]+),\s*Score:\s*(?P<score>[\d.,]+)%?,\s*Classe:\s*(?P<class_key>.+)",
        context or "",
        flags=re.IGNORECASE,
    )
    if not match:
        return {}

    return {
        "name": match.group("name").strip(),
        "score": match.group("score").strip(),
        "class_key": match.group("class_key").strip(),
    }


def _message_requests_student_result(normalized_message: str) -> bool:
    keywords = (
        "resultat",
        "score",
        "moyenne",
        "pourcentage",
        "promotion",
        "radar",
        "evaluation",
        "bilan",
        "seuil",
        "date",
        "historique",
    )
    return any(keyword in normalized_message for keyword in keywords)


def _find_student_in_message(user_message: str) -> Dict | None:
    normalized_message = _normalize_text(user_message)
    best_match = None
    best_score = (-1, -1, -1)

    for student in list_all_students():
        normalized_name = _normalize_text(student.get("name", ""))
        if not normalized_name:
            continue

        tokens = [token for token in normalized_name.split() if len(token) > 1]
        full_match = int(normalized_name in normalized_message)
        token_hits = sum(1 for token in tokens if token in normalized_message)

        if not full_match and token_hits < min(2, len(tokens)):
            continue

        score = (full_match, token_hits, len(normalized_name))
        if score > best_score:
            best_match = student
            best_score = score

    return best_match


def _find_student_from_context(context: str) -> Dict | None:
    context_data = _parse_chat_context(context)
    context_name = _normalize_text(context_data.get("name", ""))
    if not context_name:
        return None

    for student in list_all_students():
        if _normalize_text(student.get("name", "")) == context_name:
            return student
    return None


def _format_history_date(value: str) -> str:
    if not value:
        return "date inconnue"
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return value
    return parsed.strftime("%d/%m/%Y à %H:%M")


def _build_student_result_response(student: Dict, history_entry: Dict) -> str:
    result = history_entry.get("result") or {}
    percentage = float(result.get("percentage", 0))
    avg_score = float(result.get("avg_score", 0))
    required_avg = float(result.get("required_avg_score", 0))
    criteria_met = int(result.get("criteria_met", 0))
    criteria_count = int(result.get("criteria_count", 0))
    class_key = history_entry.get("class_key") or student.get("class_key") or "classe inconnue"
    threshold_status = (
        "seuil atteint"
        if result.get("promotion_eligible")
        else "seuil non atteint"
    )

    return (
        f"Le dernier resultat enregistre de {student['name']} date du {_format_history_date(history_entry.get('created_at', ''))} "
        f"en {class_key} : score global de {percentage:.1f}%, moyenne de {avg_score:.2f}/5 pour un seuil de "
        f"{required_avg:.2f}/5, {criteria_met}/{criteria_count} criteres valides, {threshold_status}."
    )


def _build_context_result_response(context: str) -> str:
    context_data = _parse_chat_context(context)
    if not context_data:
        return ""

    return (
        f"Pour l'evaluation affichee de {context_data['name']} en {context_data['class_key']}, "
        f"le score global visible est de {context_data['score']}%."
    )


def _parse_translation_request(user_message: str) -> Dict[str, str] | None:
    text = (user_message or "").strip()
    language_pattern = r"([A-Za-zÀ-ÿ\u0600-\u06FF][A-Za-zÀ-ÿ\u0600-\u06FF\s-]*)"
    patterns = [
        {
            "pattern": rf"^(?:traduire|traduis)\s+(.+?)\s+en\s+{language_pattern}$",
            "source_group": 1,
            "language_group": 2,
        },
        {
            "pattern": rf"^(?:traduire|traduis)\s+en\s+{language_pattern}\s*:\s*(.+)$",
            "source_group": 2,
            "language_group": 1,
        },
        {
            "pattern": rf"^(?:traduction)\s+en\s+{language_pattern}\s*:\s*(.+)$",
            "source_group": 2,
            "language_group": 1,
        },
        {
            "pattern": rf"^(?:traduis-moi|traduis moi)\s+(.+?)\s+en\s+{language_pattern}$",
            "source_group": 1,
            "language_group": 2,
        },
        {
            "pattern": rf"^(?:traduis-moi|traduis moi)\s+en\s+{language_pattern}\s*:\s*(.+)$",
            "source_group": 2,
            "language_group": 1,
        },
    ]

    for entry in patterns:
        match = re.match(entry["pattern"], text, flags=re.IGNORECASE | re.DOTALL)
        if not match:
            continue

        source_text = match.group(entry["source_group"]).strip().strip("\"'“”«»")
        target_language = match.group(entry["language_group"]).strip()

        if source_text and target_language:
            return {
                "source_text": source_text,
                "target_language": target_language,
            }

    return None


def _looks_like_translation_request(user_message: str) -> bool:
    normalized = _normalize_text(user_message)
    prefixes = (
        "traduire ",
        "traduis ",
        "traduction ",
        "traduire en ",
        "traduis en ",
        "traduction en ",
    )
    return any(normalized.startswith(prefix) for prefix in prefixes)


def _is_greeting(user_message: str) -> bool:
    normalized = (user_message or "").strip().lower()
    greetings = {"bonjour", "salut", "hello", "bonsoir", "coucou"}
    return normalized in greetings


def _resolve_local_chat_response(user_message: str, context: str = "") -> str:
    if _is_greeting(user_message):
        return (
            "Bonjour ! Je suis EduEval Assistant. "
            "Je peux vous aider a interpreter une evaluation, expliquer un score, "
            "ou commenter les resultats d'un eleve."
        )

    if _looks_like_translation_request(user_message):
        return ""

    normalized_message = _normalize_text(user_message)
    if not _message_requests_student_result(normalized_message):
        return ""

    referenced_student = _find_student_in_message(user_message) or _find_student_from_context(context)
    if referenced_student:
        history = list_student_evaluation_history(referenced_student["id"], limit=1)
        if history:
            return _build_student_result_response(referenced_student, history[0])
        return (
            f"{referenced_student['name']} est bien connu dans EduEval, "
            "mais aucune evaluation enregistree n'est disponible pour le moment."
        )

    return _build_context_result_response(context)


def _fallback_chat_response(user_message: str, context: str = "") -> str:
    local_response = _resolve_local_chat_response(user_message, context)
    if local_response:
        return local_response

    if context:
        return (
            "Le service IA est temporairement indisponible, mais je peux encore vous aider "
            "a partir des donnees locales. Mentionnez le nom de l'eleve ou posez une question "
            "precise sur son score, sa date d'evaluation ou sa promotion."
        )

    return (
        "Le service IA est temporairement indisponible. "
        "Je peux quand meme chercher un resultat enregistre si vous me donnez le nom complet "
        "de l'eleve."
    )


async def generate_student_report(
    student: Dict,
    result: Dict,
    criteria: List[Dict],
    scores: Dict[int, int],
) -> str:
    strongest, weakest = _category_extremes(result)
    strongest_name, strongest_vals = strongest
    weakest_name, weakest_vals = weakest
    strongest_avg = float(strongest_vals.get("avg", 0))
    weakest_avg = float(weakest_vals.get("avg", 0))
    strongest_required = float(strongest_vals.get("required_avg", 0))
    weakest_required = float(weakest_vals.get("required_avg", 0))
    strongest_met = strongest_vals.get("criteria_met", 0)
    strongest_count = strongest_vals.get("criteria_count", 0)
    weakest_met = weakest_vals.get("criteria_met", 0)
    weakest_count = weakest_vals.get("criteria_count", 0)
    projection = _project_weakest_domain_progress(criteria, scores, weakest_name)
    delay_weeks = _projection_delay_weeks(weakest_avg)

    if _use_compact_prompting():
        system = (
            "Tu es un assistant pedagogique expert. "
            "Reponds en francais, de facon directe, concrete et concise. "
            "Respecte exactement les 4 titres demandes, sans introduction ni conclusion. "
            "Maximum 120 mots. "
            "Pas de repetition du radar. "
            "Pas de conseils vagues."
        )
        user_msg = (
            f"Eleve : {student['name']}\n"
            f"Score global : {result['percentage']:.1f}%\n"
            f"Moyenne : {result['avg_score']:.2f}/5\n"
            f"Seuil : {result['required_avg_score']:.2f}/5\n"
            f"Criteres valides : {result['criteria_met']}/{result['criteria_count']}\n"
            f"Domaine fort : {strongest_name} ({strongest_avg:.1f}/5)\n"
            f"Domaine faible : {weakest_name} ({weakest_avg:.1f}/5)\n"
            f"Ecart fort/faible : {strongest_avg - weakest_avg:.1f}\n"
            f"Projection si {weakest_name} gagne +1 niveau : {projection['percentage']:.1f}% et "
            f"{projection['criteria_met']}/{projection['criteria_count']} criteres valides en {delay_weeks} semaines.\n\n"
            "Reponds exactement avec :\n"
            "## Signal différentiel\n"
            "2 phrases max.\n"
            "## Levier pédagogique\n"
            "2 phrases max.\n"
            "## Plan d'action\n"
            "3 lignes max avec [PRIORITÉ HAUTE], [LEVIER FORT], [À SUIVRE].\n"
            "## Projection chiffrée\n"
            "1 seule phrase affirmative."
        )
        temperature = 0.1
        num_predict = 160
    else:
        system = (
            "Tu es un assistant pedagogique expert. A partir des donnees d'evaluation "
            "d'un eleve, genere une analyse courte, claire et a haute valeur ajoutee. "
            "Ta sortie doit contenir exactement 4 blocs avec ces titres exacts : "
            "## Signal différentiel, ## Levier pédagogique, "
            "## Plan d'action, ## Projection chiffrée. "
            "N'ajoute aucune introduction ni conclusion. "
            "Maximum 150 mots au total. "
            "Aucune repetition avec le rapport graphique. "
            "Aucune formule generique. "
            "Ton neutre, professionnel, direct. "
            "Langue : francais."
        )
        user_msg = (
            f"{_REPORT_FEW_SHOT_PROMPT}"
            "Maintenant génère la réponse pour :\n"
            f"Données : {student['name']} | {result['percentage']:.1f}% | {result['avg_score']:.2f}/5 | "
            f"{result['criteria_met']}/{result['criteria_count']} critères |\n"
            f"fort : {strongest_name} | faible : {weakest_name}\n\n"
            "Repères internes pour enrichir l'analyse sans changer le format :\n"
            f"- Seuil attendu global : {result['required_avg_score']:.2f}/5.\n"
            f"- {strongest_name} : moyenne {strongest_avg:.1f}/5, seuil {strongest_required:.1f}/5, "
            f"{strongest_met}/{strongest_count} critères au niveau attendu.\n"
            f"- {weakest_name} : moyenne {weakest_avg:.1f}/5, seuil {weakest_required:.1f}/5, "
            f"{weakest_met}/{weakest_count} critères au niveau attendu.\n"
            f"- Profil : {_profile_label(strongest_avg, weakest_avg)}.\n"
            f"- Ecart fort/faible : {strongest_avg - weakest_avg:.1f} point.\n"
            f"- Projection si le domaine faible gagne +1 niveau : {projection['percentage']:.1f}% et "
            f"{projection['criteria_met']}/{projection['criteria_count']} critères validés en {delay_weeks} semaines.\n\n"
            "Regles absolues :\n"
            "- Maximum 150 mots au total.\n"
            "- Ne repete pas la lecture graphique.\n"
            "- Pas de conseils vagues.\n"
            "- Le bloc plan d'action doit contenir 3 points max avec les balises [PRIORITÉ HAUTE] / [LEVIER FORT] / [À SUIVRE].\n"
            "- Le bloc projection chiffrée doit etre une seule phrase affirmative et chiffre."
        )
        temperature = 0.7
        num_predict = 1200
    try:
        response = await _call_groq(
            system,
            user_msg,
            temperature=temperature,
            num_predict=num_predict,
        )
        if response.strip().startswith("⚠"):
            raise ValueError(response)
        return response
    except Exception:
        return _fallback_student_report(student, result, criteria, scores)


async def generate_chart_explanation(
    student_name: str,
    categories: List[str],
    scores: List[float],
    result: Dict,
) -> str:
    strongest, weakest = _category_extremes(result)
    strongest_name, strongest_vals = strongest
    weakest_name, weakest_vals = weakest
    strongest_required = float(strongest_vals.get("required_avg", 0))
    weakest_required = float(weakest_vals.get("required_avg", 0))
    strongest_met = strongest_vals.get("criteria_met", 0)
    strongest_count = strongest_vals.get("criteria_count", 0)
    weakest_met = weakest_vals.get("criteria_met", 0)
    weakest_count = weakest_vals.get("criteria_count", 0)
    profile = _profile_label(
        float(strongest_vals.get("avg", 0)),
        float(weakest_vals.get("avg", 0)),
    )
    threshold_status = (
        "atteint"
        if result.get("promotion_eligible")
        else "non atteint"
    )

    if _use_compact_prompting():
        system = (
            "Tu es un assistant pedagogique. "
            "Reponds en francais avec une lecture graphique tres courte, factuelle et directe. "
            "Respecte exactement le format demande. "
            "Pas de conseil pedagogique. "
            "Maximum 70 mots."
        )
        user_msg = (
            f"Eleve : {student_name}\n"
            f"Score global : {result['percentage']:.1f}%\n"
            f"Moyenne : {result['avg_score']:.2f}/5\n"
            f"Seuil : {result['required_avg_score']:.2f}/5\n"
            f"Domaine fort : {strongest_name}\n"
            f"Domaine faible : {weakest_name}\n"
            f"Profil : {profile}\n"
            f"Seuil global : {threshold_status}\n\n"
            "Reponds exactement avec :\n"
            "## Lecture du profil\n"
            "1 phrase.\n"
            "## Forces / Fragilités\n"
            "Tableau markdown 2 colonnes.\n"
            "## Verdict\n"
            "1 phrase."
        )
        temperature = 0.1
        num_predict = 110
    else:
        system = (
            "Tu es un assistant pedagogique. A partir du radar d'evaluation d'un eleve, "
            "genere une lecture graphique courte et utile. "
            "Ta reponse contient exactement 3 blocs avec ces titres exacts : "
            "## Lecture du profil, ## Forces / Fragilités, ## Verdict. "
            "Le bloc Forces / Fragilités doit etre un tableau markdown a 2 colonnes. "
            "Maximum 80 mots au total. "
            "Pas de repetition des chiffres deja visibles dans le radar. "
            "Pas de conseil pedagogique. "
            "Ton factuel, neutre, direct. "
            "Langue : francais."
        )
        user_msg = (
            f"{_CHART_FEW_SHOT_PROMPT}"
            "Maintenant génère la réponse pour :\n"
            f"Données : {student_name} | {result['percentage']:.1f}% | moyenne {result['avg_score']:.2f}/5 | "
            f"seuil {result['required_avg_score']:.2f}/5 |\n"
            f"fort : {strongest_name} | faible : {weakest_name}\n\n"
            "Repères internes pour mieux qualifier les domaines sans recopier les chiffres du radar :\n"
            f"- {strongest_name} : moyenne {float(strongest_vals.get('avg', 0)):.1f}/5, seuil {strongest_required:.1f}/5, "
            f"{strongest_met}/{strongest_count} critères au niveau attendu.\n"
            f"- {weakest_name} : moyenne {float(weakest_vals.get('avg', 0)):.1f}/5, seuil {weakest_required:.1f}/5, "
            f"{weakest_met}/{weakest_count} critères au niveau attendu.\n"
            f"- Profil global : {profile}.\n"
            f"- Seuil global : {threshold_status}.\n\n"
            "Regles absolues :\n"
            "- Maximum 80 mots au total.\n"
            "- Ne repete pas les chiffres deja visibles dans le radar.\n"
            "- Pas de conseil pedagogique.\n"
            "- Le verdict doit etre une seule phrase affirmative indiquant si le seuil est atteint et quoi surveiller."
        )
        temperature = 0.7
        num_predict = 1200
    try:
        response = await _call_groq(
            system,
            user_msg,
            temperature=temperature,
            num_predict=num_predict,
        )
        if response.strip().startswith("⚠"):
            raise ValueError(response)
        return response
    except Exception:
        return _fallback_chart_explanation(student_name, categories, scores, result)


async def generate_class_summary(
    class_key: str,
    ranked_results: List[Dict],
    mode: str = "educator",
) -> str:
    system = (
        "Tu es un assistant de direction pedagogique. "
        "Tu rediges des syntheses de classe professionnelles en francais."
    )
    struggling = [r for r in ranked_results if not r["result"]["promotion_eligible"]]
    summary_lines = [
        f"#{r['rank']} {r['student']['name']} - {r['result']['percentage']:.1f}% - "
        f"{'seuil atteint' if r['result']['promotion_eligible'] else 'sous le seuil'}"
        for r in ranked_results
    ]
    detail = (
        "Synthese simplifiee pour la direction. Mets en avant les chiffres cles et les decisions a prendre selon l atteinte des seuils Excel."
        if mode == "director"
        else "Synthese detaillee pour l'educateur avec recommandations pedagogiques par groupe et lecture des seuils Excel."
    )
    avg = sum(r["result"]["percentage"] for r in ranked_results) / len(ranked_results)
    eligible = sum(1 for r in ranked_results if r["result"]["promotion_eligible"])

    user_msg = (
        f"Genere une synthese de classe pour : {class_key}\n"
        f"Mode : {mode}\n"
        f"{detail}\n\n"
        f"Classement des eleves :\n" + "\n".join(summary_lines) + "\n\n"
        f"Eleves sous le seuil Excel : {len(struggling)}\n"
        f"Eleves eligibles a promotion selon les seuils Excel : {eligible}\n"
        f"Moyenne de classe : {avg:.1f}%"
    )
    try:
        return await _call_groq(system, user_msg)
    except Exception:
        return _fallback_class_summary(class_key, ranked_results, mode)


async def generate_orientation_recommendation(
    student_name: str,
    spec_scores: Dict[str, float],
    recommended: str,
) -> str:
    sorted_scores = sorted(spec_scores.items(), key=lambda item: item[1], reverse=True)
    scores_text = "\n".join(
        f"- {spec}: {score:.2f}/5"
        for spec, score in sorted_scores
    )

    if _use_compact_prompting():
        alternative = sorted_scores[1][0] if len(sorted_scores) > 1 else None
        system = (
            "Tu es un conseiller d'orientation. "
            "Reponds en francais avec une recommandation courte, concrete et rassurante. "
            "Maximum 90 mots. "
            "Pas de titre, pas de liste, pas de formule generique."
        )
        user_msg = (
            f"Eleve : {student_name}\n"
            f"Scores :\n{scores_text}\n"
            f"Filiere recommandee : {recommended}\n"
            f"Alternative : {alternative or 'aucune'}\n\n"
            "Ecris 3 phrases maximum :\n"
            "1. pourquoi cette filiere est la plus adaptee,\n"
            "2. quel point fort la soutient,\n"
            "3. quelle alternative peut rester envisageable."
        )
        temperature = 0.1
        num_predict = 120
    else:
        system = (
            "Tu es un conseiller en orientation professionnelle specialise dans les formations "
            "pour jeunes adultes en situation de handicap. Tu rediges des recommandations "
            "encourageantes et fondees sur les donnees."
        )
        user_msg = (
            f"Redige une recommandation d'orientation pour {student_name} "
            f"basee sur les scores suivants :\n\n"
            f"{scores_text}\n\n"
            f"Filiere recommandee : {recommended} (score le plus eleve)\n\n"
            f"Explique pourquoi cette filiere correspond au profil de l'eleve, "
            f"quels points forts la justifient, et comment aborder la formation."
        )
        temperature = 0.7
        num_predict = 1200
    try:
        return await _call_groq(
            system,
            user_msg,
            temperature=temperature,
            num_predict=num_predict,
        )
    except Exception:
        return _fallback_orientation_recommendation(student_name, spec_scores, recommended)


async def chat_with_ai(
    user_message: str,
    context: str = "",
) -> str:
    translation_request = _parse_translation_request(user_message)
    if translation_request:
        target_language = translation_request["target_language"]
        source_text = translation_request["source_text"]
        normalized_target = _normalize_text(target_language)
        system = (
            "Tu es un traducteur professionnel tres fiable. "
            f"Traduis uniquement le texte fourni vers {target_language}. "
            "Ne reponds que par la traduction finale, sans explication, sans guillemets, sans commentaire. "
            "Respecte le sens, le ton et la ponctuation. "
            "Utilise exclusivement l'alphabet naturel de la langue cible, jamais de translitteration. "
            "Si la langue cible est l'arabe, utilise un arabe standard naturel en ecriture arabe."
        )
        if normalized_target in {"arabe", "arabic", "al arabiya", "العربية"}:
            user_msg = (
                "Exemples :\n"
                "Français: Bonjour\n"
                "Arabe: مرحبًا\n\n"
                "Français: Le rapport est prêt.\n"
                "Arabe: التقرير جاهز.\n\n"
                "Français: Veuillez réessayer.\n"
                "Arabe: يُرجى إعادة المحاولة.\n\n"
                "Français: Le graphique radar sera affiché ici.\n"
                "Arabe: سيظهر الرسم البياني الراداري هنا.\n\n"
                "Traduire :\n"
                f"{source_text}"
            )
        else:
            user_msg = source_text
        try:
            response = await _call_groq(
                system,
                user_msg,
                temperature=0.0,
                num_predict=200,
            )
            if response.strip().startswith("⚠"):
                raise ValueError(response)
            return response.strip()
        except Exception:
            return (
                "La traduction IA est temporairement indisponible. "
                "Reessayez dans quelques instants."
            )

    local_response = _resolve_local_chat_response(user_message, context)
    if local_response:
        return local_response

    system = (
        "Tu es Nejib, un assistant pedagogique intelligent "
        "pour le suivi des eleves en situation de handicap. "
        "Tu reponds en francais, de facon bienveillante et professionnelle. "
        "Tu peux analyser des resultats, interpreter des graphiques, "
        "donner des conseils pedagogiques, reformuler et traduire quand on te le demande. "
        "Quand la demande est simple, reponds de facon simple et precise."
    )
    msg = (
        f"Contexte : {context}\n\nQuestion : {user_message}"
        if context else user_message
    )
    try:
        response = await _call_groq(system, msg)
        if response.strip().startswith("⚠"):
            raise ValueError(response)
        return response
    except Exception:
        return _fallback_chat_response(user_message, context)
