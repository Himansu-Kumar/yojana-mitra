"""Lightweight multilingual/semantic text embeddings using synonym expansion + signed feature hashing."""

import hashlib
import math
import re

VECTOR_DIM = 256

# Domain synonym clusters (English + Hindi/Hinglish) mapped to canonical concepts
_SYNONYMS: dict[str, tuple[str, ...]] = {
    "farmer": ("kisan", "agriculture", "farming", "crop", "krishi", "kheti", "land", "tractor"),
    "loan": ("credit", "rin", "mudra", "borrow", "finance", "lending", "interest"),
    "insurance": ("bima", "cover", "protection", "accident", "life", "suraksha"),
    "house": ("awas", "housing", "home", "shelter", "pucca", "makan"),
    "health": ("swasthya", "hospital", "medical", "treatment", "arogya", "ayushman", "doctor"),
    "woman": ("women", "female", "mahila", "girl", "mother", "pregnant", "maternity", "beti", "matru"),
    "student": ("education", "scholarship", "school", "college", "study", "vidyarthi", "shiksha"),
    "pension": ("old", "senior", "elderly", "retired", "vriddha", "widow", "vidhwa"),
    "business": ("startup", "vendor", "artisan", "craft", "msme", "enterprise", "rozgar", "skill"),
    "subsidy": ("grant", "assistance", "cash", "allowance", "benefit", "yojana", "scheme"),
    "bpl": ("poor", "poverty", "ration", "antyodaya", "garib", "low_income"),
}

_WORD_TO_CONCEPTS: dict[str, list[str]] = {}
for concept, words in _SYNONYMS.items():
    _WORD_TO_CONCEPTS.setdefault(concept, []).append(concept)
    for w in words:
        _WORD_TO_CONCEPTS.setdefault(w, []).append(concept)

_TOKEN_RE = re.compile(r"[\w\u0900-\u097f]+", re.UNICODE)


def _hash_feature(feature: str) -> tuple[int, float]:
    digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
    val = int.from_bytes(digest, "little")
    idx = val % VECTOR_DIM
    sign = 1.0 if ((val >> 8) & 1) == 0 else -1.0
    return idx, sign


def embed_text(text: str) -> list[float]:
    vec = [0.0] * VECTOR_DIM
    tokens = _TOKEN_RE.findall((text or "").lower())
    if not tokens:
        return vec

    features: list[tuple[str, float]] = []
    for i, tok in enumerate(tokens):
        features.append((f"w:{tok}", 2.0))
        for concept in _WORD_TO_CONCEPTS.get(tok, ()):
            features.append((f"c:{concept}", 2.5))
        if i + 1 < len(tokens):
            features.append((f"bg:{tok}_{tokens[i + 1]}", 1.5))
        if len(tok) >= 4:
            for n in (3, 4):
                for j in range(len(tok) - n + 1):
                    features.append((f"ng:{tok[j : j + n]}", 0.5))

    for feat, weight in features:
        idx, sign = _hash_feature(feat)
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


def embed_texts(texts: list[str]) -> list[list[float]]:
    return [embed_text(t) for t in texts]

