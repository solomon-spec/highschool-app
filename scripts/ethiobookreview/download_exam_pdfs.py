#!/usr/bin/env python3
from __future__ import annotations

from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

# Configuration
START_URL = "https://www.ethiobookreview.com/national-exams"
MAX_DEPTH = 4
PROJECT_ROOT = Path(__file__).resolve().parents[2]
DOWNLOAD_FOLDER = PROJECT_ROOT / "storage" / "raw-exams" / "ethiobookreview"
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"

DOWNLOAD_FOLDER.mkdir(parents=True, exist_ok=True)

visited: set[str] = set()


def crawl(url: str, depth: int) -> None:
    # Safety check: Depth limit, already visited, or WRONG PATH
    if depth > MAX_DEPTH or url in visited or not url.startswith(START_URL):
        return

    visited.add(url)
    print(f"[{depth}] Searching: {url}")

    try:
        # Request with a timeout to prevent hanging
        response = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=10)
        response.raise_for_status()
        soup = BeautifulSoup(response.text, "html.parser")

        for link in soup.find_all("a", href=True):
            full_url = urljoin(url, link["href"])

            # Action: Download if it's a PDF
            if full_url.lower().endswith(".pdf"):
                file_name = DOWNLOAD_FOLDER / full_url.rsplit("/", maxsplit=1)[-1]
                if not file_name.exists():
                    print(f"  >> Saving PDF: {file_name}")
                    pdf_response = requests.get(full_url, headers={"User-Agent": USER_AGENT}, timeout=10)
                    pdf_response.raise_for_status()
                    file_name.write_bytes(pdf_response.content)

            # Recursion: Follow links only if they stay within /national-exams
            elif full_url.startswith(START_URL):
                crawl(full_url, depth + 1)

    except Exception as e:
        print(f"  Skipped {url} due to error: {e}")


if __name__ == "__main__":
    print(f"Starting 4x recursive crawl on {START_URL}...")
    crawl(START_URL, 1)
    print(f"Finished! Check the '{DOWNLOAD_FOLDER}' folder.")
