"""Unit tests for core.asset_crawlers (memescreens, audibleatlas, ai_tagger)."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from core import catalog
from core.asset_crawlers.ai_tagger import TaggedAssetBatch, TaggedAssetItem, tag_newly_downloaded_assets
from core.asset_crawlers.audibleatlas import (
    AUDIBLEATLAS_CDN,
    AudibleAtlasCrawlOptions,
    _build_url as aa_build_url,
    parse_audibleatlas_html,
)
from core.asset_crawlers.memescreens import (
    MEMESCREENS_CDN,
    MemeScreensCrawlOptions,
    _build_browse_url as ms_build_url,
    parse_memescreens_html,
)


class AssetCrawlerTests(unittest.TestCase):
    def test_memescreens_split_rsc_chunk_parsing_and_url(self):
        part1 = '0:{"id":"abc","title":"Cat Laugh","slug":"cat-lau'
        part2 = 'gh-1","category":"Funny","tags":"cat,lol","file_key":"clips/cat-laugh.mp4","duration_seconds":3.2,"upvote_count":99}'
        html = (
            f'<script>self.__next_f.push([1,{json.dumps(part1)}])</script>'
            f'<script>self.__next_f.push([1,{json.dumps(part2)}])</script>'
        )
        items = parse_memescreens_html(html)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["slug"], "cat-laugh-1")
        self.assertEqual(items[0]["url"], f"{MEMESCREENS_CDN}/clips/cat-laugh.mp4")
        self.assertAlmostEqual(items[0]["duration"], 3.2)

        url = ms_build_url(MemeScreensCrawlOptions(sort="newest", category="Reactions", query="cat"), page=2)
        self.assertIn("sort=newest", url)
        self.assertIn("category=Reactions", url)
        self.assertIn("q=cat", url)
        self.assertIn("page=2", url)

    def test_audibleatlas_rsc_parsing_and_url(self):
        chunk = '{"id":129,"slug":"10-diem-129","title":"10 điểm","audioPath":"system/fae.mp3","playCount":10,"favoriteCount":236,"isPrivate":false}'
        html = f'<script>self.__next_f.push([1,{json.dumps(chunk)}])</script>'
        items = parse_audibleatlas_html(html)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["slug"], "10-diem-129")
        self.assertEqual(items[0]["favorite_count"], 236)
        self.assertEqual(items[0]["url"], f"{AUDIBLEATLAS_CDN}/system/fae.mp3")

        url_vn = aa_build_url(AudibleAtlasCrawlOptions(country="vn", view="trending", query=""), page=1)
        self.assertIn("/vn?page=1", url_vn)
        url_search = aa_build_url(AudibleAtlasCrawlOptions(country="vn", query="boom"), page=1)
        self.assertIn("/search?", url_search)
        self.assertIn("q=boom", url_search)

    def test_ai_tagger_updates_only_downloaded_items_without_clobbering(self):
        with tempfile.TemporaryDirectory() as tmp:
            cat_path = Path(tmp) / "assets_catalog.json"
            cat0 = catalog.scan_and_merge_catalog(cat_path)
            self.assertGreater(len(cat0.memes), 1)
            preserved = cat0.memes[0]
            preserved.context = "giữ nguyên mô tả tay"
            target = cat0.memes[1]
            catalog.save_catalog(cat0, cat_path)

            def fake_runner(_prompt: str) -> TaggedAssetBatch:
                return TaggedAssetBatch(
                    items=[
                        TaggedAssetItem(
                            file_path=target.file_path,
                            context="AI gán ngữ cảnh hài hước",
                            default_duration=3.5,
                        )
                    ]
                )

            n = tag_newly_downloaded_assets(
                "memes",
                [{"file_path": target.file_path, "title": "test", "duration": 3.5}],
                catalog_path=cat_path,
                runner_fn=fake_runner,
            )
            self.assertEqual(n, 1)
            cat1 = catalog.load_catalog(cat_path)
            by_fp = {m.file_path: m for m in cat1.memes}
            self.assertEqual(by_fp[preserved.file_path].context, "giữ nguyên mô tả tay")
            self.assertEqual(by_fp[target.file_path].context, "AI gán ngữ cảnh hài hước")
            self.assertEqual(by_fp[target.file_path].default_duration, 3.5)


if __name__ == "__main__":
    unittest.main()
