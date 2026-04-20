#!/usr/bin/env python3
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import mimetypes
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterable
from urllib.parse import urljoin, urlsplit

import requests
from bs4 import BeautifulSoup, NavigableString, Tag
from requests import Session


BASE_URL = "https://kehulum.com"
PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "storage" / "raw-exams" / "kehulum"
ASSET_OUTPUT_DIR = PROJECT_ROOT / "storage" / "assets"
ASSET_URL_PREFIX = "/api/tools/exam-editor/assets"
STREAM_URLS = {
    "natural-science": f"{BASE_URL}/entrance-exam/natural-science",
    "social-science": f"{BASE_URL}/entrance-exam/social-science",
}

YEAR_URL_RE = re.compile(
    rf"^{re.escape(BASE_URL)}/entrance-exam/(natural-science|social-science)/(\d{{4}})/?$"
)
EXAM_URL_RE = re.compile(
    rf"^{re.escape(BASE_URL)}/entrance-exam/"
    rf"(natural-science|social-science)/(\d{{4}})/([^/]+-\d+)/?$"
)
QUESTION_NUMBER_RE = re.compile(r"Question\s+(\d+)", re.IGNORECASE)
PAGE_NUMBER_RE = re.compile(r"/(\d+)/?$")
SKIP_TAGS = {
    "button",
    "details",
    "form",
    "input",
    "label",
    "script",
    "style",
    "summary",
}
TEXT_BLOCK_TAGS = {
    "b",
    "blockquote",
    "caption",
    "code",
    "em",
    "figcaption",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "i",
    "p",
    "pre",
    "small",
    "span",
    "strong",
}


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def unique_preserve_order(values: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for value in values:
        if value not in seen:
            seen.add(value)
            ordered.append(value)
    return ordered


def slugify_key(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")


def slugify_slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")


def asset_segment(value: str) -> str:
    return re.sub(r"[^a-z0-9._-]+", "-", value.lower()).strip("-") or "asset"


def asset_url(*segments: str) -> str:
    return f"{ASSET_URL_PREFIX}/{'/'.join(asset_segment(segment) for segment in segments)}"


def guess_extension(content_type: str, file_name_hint: str) -> str:
    mime_type = clean_text(content_type.split(";", 1)[0])
    guessed = mimetypes.guess_extension(mime_type) if mime_type else None
    if guessed:
        return guessed
    hint_extension = Path(file_name_hint).suffix
    return hint_extension or ".bin"


def parse_data_url(value: str) -> tuple[bytes, str] | None:
    match = re.match(r"^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$", value, re.IGNORECASE)
    if not match:
        return None
    content_type = clean_text(match.group(1) or "application/octet-stream")
    try:
        return base64.b64decode(match.group(2)), content_type
    except (ValueError, TypeError):
        return None


def inner_html(node: Tag | BeautifulSoup) -> str:
    return "".join(str(child) for child in node.contents).strip()


def strip_kehulum_suffix(value: str) -> str:
    return re.sub(r"\s*\|\s*Kehulum\s*$", "", value).strip()


def parse_page_number(page_url: str, exam_url: str) -> int:
    if page_url.rstrip("/") == exam_url.rstrip("/"):
        return 1
    match = PAGE_NUMBER_RE.search(page_url.rstrip("/"))
    return int(match.group(1)) if match else 1


def build_image_block(
    image: Tag,
    image_resolver: Callable[[str], str] | None = None,
) -> dict[str, Any]:
    source_url = urljoin(BASE_URL, image.get("src", ""))
    resolved_url = image_resolver(source_url) if image_resolver else source_url
    return {
        "type": "image",
        "url": resolved_url,
        "alt": clean_text(image.get("alt", "")),
    }


def merge_adjacent_text_blocks(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    for block in blocks:
        if not block:
            continue
        if block.get("type") == "text":
            text = clean_text(block.get("text", ""))
            if not text:
                continue
            if merged and merged[-1].get("type") == "text":
                merged[-1]["text"] = clean_text(f"{merged[-1]['text']} {text}")
            else:
                merged.append({"type": "text", "text": text})
            continue
        merged.append(block)
    return merged


def blocks_to_text(blocks: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for block in blocks:
        block_type = block.get("type")
        if block_type == "text":
            parts.append(clean_text(block.get("text", "")))
        elif block_type == "list":
            parts.extend(clean_text(item) for item in block.get("items", []) if clean_text(item))
        elif block_type == "table":
            parts.append(clean_text(block.get("text", "")))
    return clean_text(" ".join(part for part in parts if part))


def extract_content_blocks(
    node: Tag | BeautifulSoup,
    image_resolver: Callable[[str], str] | None = None,
) -> list[dict[str, Any]]:
    def walk(current: Any) -> list[dict[str, Any]]:
        if isinstance(current, NavigableString):
            text = clean_text(str(current))
            return [{"type": "text", "text": text}] if text else []

        if not isinstance(current, Tag):
            return []

        if current.name in SKIP_TAGS:
            return []

        if current.name == "img":
            return [build_image_block(current, image_resolver=image_resolver)]

        if current.name == "br":
            return []

        if current.name in {"ul", "ol"}:
            items = [
                clean_text(li.get_text(" ", strip=True))
                for li in current.find_all("li", recursive=False)
                if clean_text(li.get_text(" ", strip=True))
            ]
            return [{"type": "list", "ordered": current.name == "ol", "items": items}] if items else []

        if current.name == "table":
            return [
                {
                    "type": "table",
                    "text": clean_text(current.get_text(" ", strip=True)),
                    "html": str(current),
                }
            ]

        if current.name in TEXT_BLOCK_TAGS and not current.find(["img", "table", "ul", "ol"]):
            text = clean_text(current.get_text(" ", strip=True))
            return [{"type": "text", "text": text}] if text else []

        blocks: list[dict[str, Any]] = []
        for child in current.children:
            blocks.extend(walk(child))
        if blocks:
            return merge_adjacent_text_blocks(blocks)

        text = clean_text(current.get_text(" ", strip=True))
        return [{"type": "text", "text": text}] if text else []

    return merge_adjacent_text_blocks(walk(node))


def build_content(
    node: Tag | BeautifulSoup | None,
    image_resolver: Callable[[str], str] | None = None,
) -> dict[str, Any]:
    if node is None:
        return {"text": "", "html": "", "blocks": []}

    blocks = extract_content_blocks(node, image_resolver=image_resolver)
    html = inner_html(node)
    text = blocks_to_text(blocks) or clean_text(node.get_text(" ", strip=True))
    return {"text": text, "html": html, "blocks": blocks}


def iter_json_ld(soup: BeautifulSoup) -> Iterable[Any]:
    for script in soup.select('script[type="application/ld+json"]'):
        raw = script.string or script.get_text()
        raw = raw.strip()
        if not raw:
            continue
        try:
            yield json.loads(raw)
        except json.JSONDecodeError:
            continue


def extract_urls_from_json_ld(value: Any) -> list[str]:
    urls: list[str] = []
    if isinstance(value, dict):
        for key, nested in value.items():
            if key in {"url", "item"} and isinstance(nested, str):
                urls.append(urljoin(BASE_URL, nested))
            else:
                urls.extend(extract_urls_from_json_ld(nested))
    elif isinstance(value, list):
        for item in value:
            urls.extend(extract_urls_from_json_ld(item))
    return urls


class KehulumScraper:
    def __init__(self, delay: float, timeout: float, retries: int) -> None:
        self.delay = delay
        self.timeout = timeout
        self.retries = retries
        self.last_request_at = 0.0
        self.session = self._build_session()
        self.image_cache: dict[str, str] = {}
        self.asset_segments: tuple[str, ...] = ("kehulum",)

    def _build_session(self) -> Session:
        session = requests.Session()
        session.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/123.0.0.0 Safari/537.36"
                ),
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
                "Cache-Control": "no-cache",
                "Pragma": "no-cache",
            }
        )
        return session

    def fetch_page(self, url: str) -> dict[str, Any]:
        now = time.time()
        elapsed = now - self.last_request_at
        if elapsed < self.delay:
            time.sleep(self.delay - elapsed)

        last_error: Exception | None = None
        for attempt in range(1, self.retries + 1):
            try:
                response = self.session.get(url, timeout=self.timeout)
                self.last_request_at = time.time()
                response.raise_for_status()
                return {
                    "url": response.url,
                    "text": response.text,
                    "soup": BeautifulSoup(response.text, "html.parser"),
                }
            except requests.RequestException as exc:
                last_error = exc
                status = None
                if isinstance(exc, requests.HTTPError):
                    status = exc.response.status_code if exc.response else None
                if attempt == self.retries:
                    break
                backoff = min(2.0, 0.5 * attempt)
                log(
                    f"[retry {attempt}/{self.retries}] {url} failed"
                    + (f" with status {status}" if status else "")
                    + f"; sleeping {backoff:.1f}s"
                )
                time.sleep(backoff)

        raise RuntimeError(f"Failed to fetch {url}: {last_error}") from last_error

    def fetch_binary(self, url: str) -> tuple[bytes, str]:
        now = time.time()
        elapsed = now - self.last_request_at
        if elapsed < self.delay:
            time.sleep(self.delay - elapsed)

        last_error: Exception | None = None
        for attempt in range(1, self.retries + 1):
            try:
                response = self.session.get(url, timeout=self.timeout)
                self.last_request_at = time.time()
                response.raise_for_status()
                return response.content, response.headers.get("Content-Type", "")
            except requests.RequestException as exc:
                last_error = exc
                status = None
                if isinstance(exc, requests.HTTPError):
                    status = exc.response.status_code if exc.response else None
                if attempt == self.retries:
                    break
                backoff = min(2.0, 0.5 * attempt)
                log(
                    f"[retry {attempt}/{self.retries}] {url} failed"
                    + (f" with status {status}" if status else "")
                    + f"; sleeping {backoff:.1f}s"
                )
                time.sleep(backoff)

        raise RuntimeError(f"Failed to fetch binary asset {url}: {last_error}") from last_error

    def resolve_image_url(self, image_url: str) -> str:
        image_url = clean_text(image_url)
        if not image_url:
            return image_url

        data_url = parse_data_url(image_url) if image_url.startswith("data:") else None
        cache_source = image_url
        if data_url:
            content, content_type = data_url
            fingerprint = hashlib.sha256(content).hexdigest()
            cache_source = f"data:{content_type}:{fingerprint}"

        cache_key = "::".join((*self.asset_segments, cache_source))
        if cache_key in self.image_cache:
            return self.image_cache[cache_key]

        if data_url:
            file_name_hint = "image"
        else:
            try:
                content, content_type = self.fetch_binary(image_url)
            except RuntimeError as exc:
                log(f"[warn] could not store image {image_url}: {exc}")
                return image_url
            file_name_hint = Path(urlsplit(image_url).path).name or "image"

        file_base = asset_segment(Path(file_name_hint).stem or "image")
        extension = guess_extension(content_type, file_name_hint)
        fingerprint = hashlib.sha256(content).hexdigest()[:24]
        relative_segments = [*self.asset_segments]
        target_dir = ASSET_OUTPUT_DIR.joinpath(*relative_segments)
        target_dir.mkdir(parents=True, exist_ok=True)
        target_name = f"{file_base}-{fingerprint}{extension}"
        target_path = target_dir / target_name
        if not target_path.exists():
            target_path.write_bytes(content)

        stored_url = asset_url(*relative_segments, target_name)
        self.image_cache[cache_key] = stored_url
        return stored_url

    def parse_stream_years(self, stream: str) -> list[dict[str, str]]:
        page = self.fetch_page(STREAM_URLS[stream])
        soup = page["soup"]

        year_urls: list[str] = []
        for data in iter_json_ld(soup):
            year_urls.extend(extract_urls_from_json_ld(data))
        for anchor in soup.select("a[href]"):
            year_urls.append(urljoin(BASE_URL, anchor["href"]))

        items: list[dict[str, str]] = []
        for year_url in unique_preserve_order(url.rstrip("/") for url in year_urls):
            match = YEAR_URL_RE.match(year_url)
            if not match or match.group(1) != stream:
                continue
            items.append({"year": match.group(2), "url": year_url})

        items.sort(key=lambda item: item["year"], reverse=True)
        return items

    def parse_year_exams(self, year_url: str) -> list[str]:
        page = self.fetch_page(year_url)
        soup = page["soup"]

        exam_urls: list[str] = []
        for data in iter_json_ld(soup):
            exam_urls.extend(extract_urls_from_json_ld(data))
        for anchor in soup.select("a[href]"):
            exam_urls.append(urljoin(BASE_URL, anchor["href"]))

        cleaned: list[str] = []
        for exam_url in unique_preserve_order(url.rstrip("/") for url in exam_urls):
            if EXAM_URL_RE.match(exam_url):
                cleaned.append(exam_url)
        return cleaned

    def parse_exam(self, exam_url: str) -> dict[str, Any]:
        first_page = self.fetch_page(exam_url)
        first_soup = first_page["soup"]
        page_urls = self._page_urls(first_soup, exam_url)
        stream, year, slug = self._parse_stream_year_and_slug(exam_url)
        previous_asset_segments = self.asset_segments
        self.asset_segments = ("kehulum", stream, year, slugify_slug(slug))
        title = self._extract_exam_title(first_soup)
        meta = self._parse_exam_meta(first_soup)

        items: list[dict[str, Any]] = []
        question_count = 0
        resource_count = 0
        seen_question_numbers: set[int] = set()
        try:
            for index, page_url in enumerate(page_urls, start=1):
                page = first_page if index == 1 else self.fetch_page(page_url)
                for item in self._parse_page_items(page["soup"], page_url, exam_url):
                    if item["type"] == "question":
                        if item["number"] in seen_question_numbers:
                            log(f"[warn] duplicate question {item['number']} on {page_url}; skipping")
                            continue
                        seen_question_numbers.add(item["number"])
                        question_count += 1
                    else:
                        resource_count += 1
                        item["role"] = "intro" if question_count == 0 else "shared"
                        item["id"] = f"r{resource_count}"
                    items.append(item)

            declared_question_count = meta.get("details", {}).get("number_of_questions")
            declared_question_count_int = None
            if isinstance(declared_question_count, str):
                digits = re.search(r"\d+", declared_question_count)
                if digits:
                    declared_question_count_int = int(digits.group())

            return {
                "id": f"{stream}/{year}/{slug}",
                "url": exam_url,
                "title": title,
                "stream": stream,
                "ethiopian_year": year,
                "slug": slug,
                "page_count": len(page_urls),
                "page_urls": page_urls,
                "meta": meta,
                "items": items,
                "stats": {
                    "question_count": question_count,
                    "resource_count": resource_count,
                    "declared_question_count": declared_question_count_int,
                    "choice_counts": {
                        "min": min(
                            (
                                len(item["choices"])
                                for item in items
                                if item["type"] == "question"
                            ),
                            default=0,
                        ),
                        "max": max(
                            (
                                len(item["choices"])
                                for item in items
                                if item["type"] == "question"
                            ),
                            default=0,
                        ),
                    },
                },
            }
        finally:
            self.asset_segments = previous_asset_segments

    def _page_urls(self, soup: BeautifulSoup, exam_url: str) -> list[str]:
        nav = soup.select_one('nav[aria-label="Pagination"]')
        if not nav:
            return [exam_url]

        page_numbers: set[int] = {1}
        for anchor in nav.select("a[href]"):
            href = urljoin(BASE_URL, anchor["href"]).rstrip("/")
            if not href.startswith(exam_url.rstrip("/") + "/"):
                continue
            match = PAGE_NUMBER_RE.search(href)
            if match:
                page_numbers.add(int(match.group(1)))

        return [exam_url] + [
            f"{exam_url.rstrip('/')}/{page_number}"
            for page_number in sorted(page_numbers)
            if page_number > 1
        ]

    def _extract_exam_title(self, soup: BeautifulSoup) -> str:
        for selector in ("main h1", ".exam-hero h1", "h1"):
            node = soup.select_one(selector)
            if node and clean_text(node.get_text(" ", strip=True)):
                return strip_kehulum_suffix(clean_text(node.get_text(" ", strip=True)))

        og_title = soup.select_one('meta[property="og:title"][content]')
        if og_title:
            return strip_kehulum_suffix(clean_text(og_title["content"]))

        title_node = soup.select_one("title")
        if title_node:
            return strip_kehulum_suffix(clean_text(title_node.get_text(" ", strip=True)))

        return ""

    def _parse_exam_meta(self, soup: BeautifulSoup) -> dict[str, Any]:
        header_wrapper = None
        for wrapper in soup.select("div.exam-items-list-wrapper.exam-page-no"):
            if wrapper.select_one("div.isQuestionNo h3"):
                continue
            header_wrapper = wrapper
            break

        if header_wrapper is None:
            return {"title": "", "issuer": "", "notes": [], "details": {}}

        description = header_wrapper.select_one(".order-note__description") or header_wrapper
        title_node = description.select_one("h1, h2")
        meta_title = clean_text(title_node.get_text(" ", strip=True)) if title_node else ""

        details: dict[str, str] = {}
        for item in description.select("li"):
            raw_text = clean_text(item.get_text(" ", strip=True))
            if ":" not in raw_text:
                continue
            key, value = raw_text.split(":", 1)
            details[slugify_key(key)] = clean_text(value)

        paragraphs = [
            clean_text(paragraph.get_text(" ", strip=True))
            for paragraph in description.select("p")
            if clean_text(paragraph.get_text(" ", strip=True))
        ]

        issuer = paragraphs[0] if paragraphs else ""
        notes = paragraphs[1:] if len(paragraphs) > 1 else []
        return {
            "title": meta_title,
            "issuer": issuer,
            "notes": notes,
            "details": details,
        }

    def _parse_page_items(
        self,
        soup: BeautifulSoup,
        page_url: str,
        exam_url: str,
    ) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        page_number = parse_page_number(page_url, exam_url)

        for wrapper in soup.select("div.exam-items-list-wrapper.exam-page-no"):
            heading = wrapper.select_one("div.isQuestionNo h3")
            if heading is None:
                resource = self._parse_resource_wrapper(wrapper, page_url, page_number)
                if resource["content"]["blocks"]:
                    items.append(resource)
                continue
            items.append(self._parse_question_wrapper(wrapper, page_url, page_number))

        return items

    def _parse_resource_wrapper(
        self,
        wrapper: Tag,
        page_url: str,
        page_number: int,
    ) -> dict[str, Any]:
        content_node = wrapper.select_one(".order-note__description") or wrapper
        return {
            "type": "resource",
            "page": page_number,
            "page_url": page_url,
            "source_id": clean_text(wrapper.get("id", "")),
            "content": build_content(content_node, image_resolver=self.resolve_image_url),
        }

    def _parse_question_wrapper(
        self,
        wrapper: Tag,
        page_url: str,
        page_number: int,
    ) -> dict[str, Any]:
        heading = wrapper.select_one("div.isQuestionNo h3")
        heading_text = clean_text(heading.get_text(" ", strip=True)) if heading else ""
        number_match = QUESTION_NUMBER_RE.search(heading_text)
        if not number_match:
            raise ValueError(f"Could not parse question number from {heading_text!r}")

        number = int(number_match.group(1))
        question_node = wrapper.select_one("div.isQuesion")
        stem = build_content(question_node, image_resolver=self.resolve_image_url)

        choices: list[dict[str, Any]] = []
        for choice in wrapper.select("div.cho-item"):
            label = clean_text(choice.get("ans", ""))
            content_node = choice.select_one(".cho-inner")
            if content_node is None:
                continue

            fragment = BeautifulSoup(inner_html(content_node), "html.parser")
            root = fragment.body or fragment
            for badge in root.select(".choice-letter-lables"):
                badge.decompose()

            choices.append(
                {
                    "key": label,
                    "content": build_content(root, image_resolver=self.resolve_image_url),
                }
            )

        if choices and len(choices) != 4:
            log(f"[warn] question {number} on {page_url} has {len(choices)} choices")

        explanation = None
        explanation_node = wrapper.select_one(".answer-discuss-left")
        if explanation_node is not None:
            explanation_content = build_content(explanation_node, image_resolver=self.resolve_image_url)
            if explanation_content["text"] and "No explanation yet" not in explanation_content["text"]:
                explanation = explanation_content

        return {
            "type": "question",
            "id": f"q{number}",
            "number": number,
            "page": page_number,
            "page_url": page_url,
            "source_id": clean_text(wrapper.get("id", "")),
            "stem": stem,
            "choices": choices,
            "explanation": explanation,
        }

    def _parse_stream_year_and_slug(self, exam_url: str) -> tuple[str, str, str]:
        match = EXAM_URL_RE.match(exam_url.rstrip("/"))
        if not match:
            raise ValueError(f"Unrecognized exam URL format: {exam_url}")
        return match.group(1), match.group(2), match.group(3)


def convert_editor_blocks(blocks: list[dict[str, Any]], block_prefix: str) -> list[dict[str, Any]]:
    converted: list[dict[str, Any]] = []

    for index, block in enumerate(blocks, start=1):
        block_id = f"{block_prefix}-b{index}"
        block_type = block.get("type")

        if block_type == "image":
            converted.append(
                {
                    "id": block_id,
                    "type": "image",
                    "url": clean_text(block.get("url", "")),
                    "alt": clean_text(block.get("alt", "")),
                    "caption": clean_text(block.get("caption", "")),
                }
            )
            continue

        if block_type == "list":
            converted.append(
                {
                    "id": block_id,
                    "type": "list",
                    "ordered": bool(block.get("ordered")),
                    "items": [
                        clean_text(item)
                        for item in block.get("items", [])
                        if clean_text(item)
                    ],
                }
            )
            continue

        if block_type == "table":
            converted.append(
                {
                    "id": block_id,
                    "type": "table",
                    "rows": [],
                    "html": clean_text(block.get("html", "")),
                    "caption": clean_text(block.get("text", "")),
                }
            )
            continue

        converted.append(
            {
                "id": block_id,
                "type": "text",
                "text": clean_text(block.get("text", "")),
            }
        )

    return converted


def convert_editor_content(content: dict[str, Any], block_prefix: str) -> dict[str, Any]:
    blocks = convert_editor_blocks(content.get("blocks", []), block_prefix)
    if blocks:
        return {"blocks": blocks}

    if clean_text(content.get("html", "")):
        return {
            "blocks": [
                {
                    "id": f"{block_prefix}-html",
                    "type": "html",
                    "html": clean_text(content.get("html", "")),
                    "label": "Imported HTML",
                }
            ]
        }

    return {
        "blocks": [
            {
                "id": f"{block_prefix}-text",
                "type": "text",
                "text": clean_text(content.get("text", "")),
            }
        ]
    }


def plain_text_from_blocks(blocks: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for block in blocks:
        block_type = block.get("type")
        if block_type == "text":
            parts.append(clean_text(block.get("text", "")))
        elif block_type == "image":
            parts.append(clean_text(f"{block.get('alt', '')} {block.get('caption', '')}"))
        elif block_type == "formula":
            parts.append(clean_text(f"{block.get('latex', '')} {block.get('caption', '')}"))
        elif block_type == "table":
            rows = block.get("rows", [])
            row_text = " ".join(" ".join(clean_text(cell) for cell in row) for row in rows if isinstance(row, list))
            parts.append(clean_text(f"{block.get('caption', '')} {block.get('html', '')} {row_text}"))
        elif block_type == "list":
            parts.extend(clean_text(item) for item in block.get("items", []) if clean_text(item))
        elif block_type == "html":
            parts.append(clean_text(f"{block.get('label', '')} {block.get('html', '')}"))
    return clean_text(" ".join(parts))


def infer_subject_slug(exam: dict[str, Any]) -> str:
    slug = clean_text(exam.get("slug", ""))
    if slug:
        return slug.split("-", maxsplit=1)[0]
    return "general"


def count_media_stats(resources: list[dict[str, Any]], questions: list[dict[str, Any]]) -> dict[str, int]:
    image_count = 0
    table_count = 0
    formula_count = 0

    all_blocks: list[dict[str, Any]] = []
    for resource in resources:
        all_blocks.extend(resource["content"]["blocks"])
    for question in questions:
        all_blocks.extend(question["stem"]["blocks"])
        all_blocks.extend(question["explanation"]["blocks"])
        for choice in question["choices"]:
            all_blocks.extend(choice["content"]["blocks"])

    for block in all_blocks:
        if block.get("type") == "image":
            image_count += 1
        elif block.get("type") == "table":
            table_count += 1
        elif block.get("type") == "formula":
            formula_count += 1

    return {
        "imageCount": image_count,
        "tableCount": table_count,
        "formulaCount": formula_count,
    }


def build_single_exam_document(exam: dict[str, Any], timestamp: str) -> dict[str, Any]:
    subject = infer_subject_slug(exam)
    exam_id = slugify_slug(f"{exam['stream']}-{exam['ethiopian_year']}-{exam['slug']}")

    resources: list[dict[str, Any]] = []
    questions: list[dict[str, Any]] = []

    resource_counter = 0
    for item in exam["items"]:
        if item["type"] == "resource":
            resource_counter += 1
            role = "intro" if clean_text(item.get("role", "")) == "intro" else "shared"
            resources.append(
                {
                    "id": clean_text(item.get("id", "")) or f"resource-{resource_counter}",
                    "title": f"{role.title()} resource {resource_counter}",
                    "role": role,
                    "content": convert_editor_content(item["content"], f"{exam_id}-resource-{resource_counter}"),
                }
            )
            continue

        question_number = len(questions) + 1
        questions.append(
            {
                "id": clean_text(item.get("id", "")) or f"question-{question_number}",
                "number": question_number,
                "stem": convert_editor_content(item["stem"], f"{exam_id}-question-{question_number}-stem"),
                "choices": [
                    {
                        "id": f"{exam_id}-question-{question_number}-choice-{choice_index + 1}",
                        "key": choice.get("key", chr(65 + choice_index)),
                        "content": convert_editor_content(
                            choice["content"],
                            f"{exam_id}-question-{question_number}-choice-{choice_index + 1}",
                        ),
                    }
                    for choice_index, choice in enumerate(item.get("choices", []))
                ],
                "answerKey": "",
                "explanation": convert_editor_content(
                    item.get("explanation") or {"text": "", "html": "", "blocks": []},
                    f"{exam_id}-question-{question_number}-explanation",
                ),
            }
        )

    media_stats = count_media_stats(resources, questions)
    search_parts = [
        exam["title"],
        exam["stream"],
        exam["ethiopian_year"],
        subject,
        *(
            plain_text_from_blocks(resource["content"]["blocks"])
            for resource in resources
        ),
        *(
            " ".join(
                [
                    plain_text_from_blocks(question["stem"]["blocks"]),
                    plain_text_from_blocks(question["explanation"]["blocks"]),
                    *(
                        plain_text_from_blocks(choice["content"]["blocks"])
                        for choice in question["choices"]
                    ),
                ]
            )
            for question in questions
        ),
    ]

    return {
        "schemaVersion": 3,
        "id": exam_id,
        "title": exam["title"],
        "stream": exam["stream"],
        "subject": subject,
        "ethiopianYear": exam["ethiopian_year"],
        "questionType": "single_choice",
        "source": {
            "provider": "kehulum",
            "sourceUrl": exam["url"],
            "externalId": exam["id"],
            "importedFileName": "",
        },
        "metadata": {
            "notes": exam.get("meta", {}).get("notes", []),
            "tags": [],
            "status": "draft",
        },
        "resources": resources,
        "questions": questions,
        "revision": 1,
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "searchText": clean_text(" ".join(part for part in search_parts if clean_text(part))),
        "stats": {
            "questionCount": len(questions),
            "resourceCount": len(resources),
            **media_stats,
        },
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "Scrape Kehulum entrance exams into single-file exam JSON documents "
            "that can be imported directly into the exam editor."
        )
    )
    parser.add_argument(
        "--stream",
        choices=["all", "natural-science", "social-science"],
        default="all",
        help="Which stream to scrape. Defaults to all.",
    )
    parser.add_argument(
        "--year",
        action="append",
        dest="years",
        help="Limit to one or more Ethiopian years, for example --year 2016 --year 2017.",
    )
    parser.add_argument(
        "--limit-exams",
        type=int,
        default=None,
        help="Stop after scraping this many exams total. Useful for testing.",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=0.35,
        help="Seconds to wait between HTTP requests. Defaults to 0.35.",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=30.0,
        help="Per-request timeout in seconds. Defaults to 30.",
    )
    parser.add_argument(
        "--retries",
        type=int,
        default=3,
        help="How many times to retry a failed request. Defaults to 3.",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help=f"Where to write the single-exam JSON files. Defaults to {DEFAULT_OUTPUT_DIR}.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional manifest JSON path for a summary of the exported exam files.",
    )
    return parser.parse_args()


def selected_streams(stream_arg: str) -> list[str]:
    if stream_arg == "all":
        return list(STREAM_URLS)
    return [stream_arg]


def main() -> int:
    args = parse_args()
    scraper = KehulumScraper(delay=args.delay, timeout=args.timeout, retries=args.retries)
    year_filter = set(args.years or [])
    total_exams = 0
    exam_documents: list[dict[str, Any]] = []
    written_files: list[str] = []
    timestamp = datetime.now(timezone.utc).isoformat()

    for stream in selected_streams(args.stream):
        log(f"[stream] {stream}")
        years = scraper.parse_stream_years(stream)
        if year_filter:
            years = [item for item in years if item["year"] in year_filter]

        for year_item in years:
            if args.limit_exams is not None and total_exams >= args.limit_exams:
                break

            year = year_item["year"]
            year_url = year_item["url"]
            log(f"  [year] {year} -> {year_url}")
            exam_urls = scraper.parse_year_exams(year_url)

            for exam_url in exam_urls:
                if args.limit_exams is not None and total_exams >= args.limit_exams:
                    break
                total_exams += 1
                log(f"    [exam {total_exams}] {exam_url}")
                exam_documents.append(build_single_exam_document(scraper.parse_exam(exam_url), timestamp))

    args.output_dir.mkdir(parents=True, exist_ok=True)

    for document in exam_documents:
        target_path = args.output_dir / document["stream"] / document["ethiopianYear"] / f"{document['id']}.json"
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_text(json.dumps(document, ensure_ascii=False, indent=2), encoding="utf-8")
        written_files.append(str(target_path.relative_to(args.output_dir)))

    if args.output is not None:
        manifest = {
            "source": f"{BASE_URL}/entrance-exam",
            "scrapedAt": timestamp,
            "outputDir": str(args.output_dir),
            "filters": {
                "stream": args.stream,
                "years": sorted(year_filter) if year_filter else None,
                "limitExams": args.limit_exams,
                "delay": args.delay,
            },
            "summary": {
                "examCount": len(exam_documents),
                "questionCount": sum(document["stats"]["questionCount"] for document in exam_documents),
                "resourceCount": sum(document["stats"]["resourceCount"] for document in exam_documents),
            },
            "files": written_files,
        }
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
        log(f"[manifest] wrote {args.output}")

    log(f"[done] wrote {len(exam_documents)} exam files under {args.output_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
