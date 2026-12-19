"""Isolated CLI entrypoint for Affiliate pipeline."""

from __future__ import annotations

import argparse
import json
import sys

from .fusion_director import generate_fusion_draft
from .media_vault import approve_video, download_reference_video, generate_dm_template, mark_contacted, reject_video
from .review import render_affiliate
from .store import AffiliateStore


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="affiliate-cli", description="Affiliate Video Pipeline (Isolated)")
    sub = p.add_subparsers(dest="cmd", required=True)

    dl = sub.add_parser("vault-dl", help="Tải video tham khảo vào reference_pending/")
    dl.add_argument("product_id")
    dl.add_argument("url")

    mc = sub.add_parser("vault-contacted", help="Đánh dấu đã nhắn tin xin phép")
    mc.add_argument("product_id")
    mc.add_argument("video_id")

    ap = sub.add_parser("vault-approve", help="Duyệt video chuyển sang approved_broll/")
    ap.add_argument("product_id")
    ap.add_argument("video_id")
    ap.add_argument("--note", default="")
    ap.add_argument("--trim", default="", help="VD: 1.0-4.0,6.0-9.0")

    rj = sub.add_parser("vault-reject", help="Từ chối video")
    rj.add_argument("product_id")
    rj.add_argument("video_id")
    rj.add_argument("--reason", default="")

    dm = sub.add_parser("dm-template", help="In mẫu tin nhắn xin phép")
    dm.add_argument("creator")
    dm.add_argument("--url", default="")
    dm.add_argument("--product", default="")

    dr = sub.add_parser("direct", help="Chạy AI Fusion Director cho product_id")
    dr.add_argument("product_id")
    dr.add_argument("--extra", default="")

    rd = sub.add_parser("render", help="Render video Affiliate vào workspace/affiliate/products/<id>/outputs/")
    rd.add_argument("product_id")
    rd.add_argument("--preset", choices=["center", "top_compact", "bottom_compact"], default="top_compact")
    return p


def main(argv: list[str] | None = None) -> None:
    args = build_parser().parse_args(argv)
    match args.cmd:
        case "vault-dl":
            item = download_reference_video(args.product_id, args.url)
            print(json.dumps(item.model_dump(), ensure_ascii=False, indent=2))
        case "vault-contacted":
            item = mark_contacted(args.product_id, args.video_id)
            print(f"OK: {item.video_id} -> {item.status}")
        case "vault-approve":
            ranges = []
            for part in [x.strip() for x in args.trim.split(",") if x.strip()]:
                a, b = part.split("-", 1)
                ranges.append((float(a), float(b)))
            item = approve_video(args.product_id, args.video_id, permission_note=args.note, trim_ranges=ranges)
            print(f"Approved: {item.file_rel_path}")
        case "vault-reject":
            item = reject_video(args.product_id, args.video_id, reason=args.reason)
            print(f"Rejected: {item.video_id}")
        case "dm-template":
            print(generate_dm_template(args.creator, args.url, args.product))
        case "direct":
            res = generate_fusion_draft(args.product_id, extra_instruction=args.extra)
            print(json.dumps(res, ensure_ascii=False, indent=2))
        case "render":
            res = render_affiliate(args.product_id, card_layout_preset=args.preset, store=AffiliateStore())
            print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main(sys.argv[1:])
