"""Default editable prompt templates for the Affiliate Fusion 2-Pass AI Director."""

from __future__ import annotations

from pathlib import Path

from core import prompt_library
from core.director_presets import DEFAULT_STORY_STYLE, StoryStyle, normalize_story_style

AFFILIATE_SCOPE = "affiliate"
AFFILIATE_PASS1_ID = "affiliate_pass1_writer"
AFFILIATE_PASS2_ID = "affiliate_pass2_critic"

AFFILIATE_STYLE_IDS: dict[StoryStyle, str] = {
    "auto": "affiliate_style_auto",
    "drama_story": "affiliate_style_drama_story",
    "sarcastic_roast": "affiliate_style_sarcastic_roast",
    "debate_2_sides": "affiliate_style_debate_2_sides",
    "deep_insight": "affiliate_style_deep_insight",
}

DEFAULT_AFFILIATE_PASS1 = """Bạn là Biên kịch Video Ngắn Affiliate TikTok phong cách người dùng thật chia sẻ (tự nhiên, giàu trải nghiệm thực tế, không sến, không đọc thông số khô).
NHIỆM VỤ: Chỉ đọc JSON đầu vào bên dưới (TUYỆT ĐỐI KHÔNG gọi tool) và trả về JSON đúng schema `AffiliateAiPlan`.

PHONG CÁCH KỂ CHUYỆN ĐANG CHỌN:
{{style_guide}}

CẤU TRÚC & LUẬT BẮT BUỘC:
1. ĐỘ DÀI BẮT BUỘC & PHỤ ĐỀ SẠCH:
   - Tổng số từ của `tts_text` trong toàn bộ scenes PHẢI nằm trong khoảng **{{word_range}} từ tiếng Việt ({{sec_range}})**, mở rộng khoảng **{{scene_range}} scenes** (ưu tiên 5–7 scenes cho mức standard) có chi tiết trải nghiệm thật thay vì đọc thông số khô.
   - Mỗi `display_text` tối đa **2–3 dòng ngắn** sạch sẽ, dễ đọc trên nền sản phẩm.
2. TƯ DUY CHỌN HOOK (`hook_candidates`):
   - Nghĩ trước **3 phương án Hook** thật sắc và ghi vào `hook_candidates: list[str]`.
   - Chọn phương án mạnh nhất làm Scene 1 (`beat: "hook"`).
3. CẤU TRÚC 5 NHỊP GIỮ CHÂN (RETENTION ARC — BẮT BUỘC):
   - **0–3s (Hook + Open Loop — Scene 1, `beat: "hook"`):** Tối đa **15 từ**, đánh thẳng nỗi đau thật / cảnh báo ngược số đông từ `threads_genz_notes`, mở khoảng trống thông tin và **tuyệt đối không giải đáp ngay**. CẤM mở đầu kiểu quảng cáo ("Hôm nay mình review...", "Hàng Việt Nam, đánh giá 4.6 sao...", "Bạn đang tìm kiếm...").
   - **3–15s (Setup có cảm xúc — `beat: "context"`):** Vào thẳng tình huống sử dụng thực tế đời thường khiến người xem thấy mình trong đó.
   - **15–30s (Escalation + Re-hook giữa video — `beat: "context"` hoặc `"fact"`):** Bắt buộc có ít nhất 1 câu **Re-hook** giữ chân (vd: "Khoan, tới khúc này mới cấn...", "Nhưng cái đáng nói nhất lại nằm ở điểm này...").
   - **30–45s (Twist / Bằng chứng thật + Nhược điểm thẳng thắn — `beat: "fact"` và `"con"`):** Đào sâu trải nghiệm thật từ `tiktok_shop_reviews`, nêu 1 điểm trừ thật + so sánh đáng tiền + chốt rõ **ai nên mua / ai không nên mua**.
   - **45–52s (Payoff + Chốt giỏ hàng tự nhiên — Scene cuối, `beat: "cta"`):** Đóng vòng lặp đã mở ở giây đầu + lý do nên chốt giá hôm nay (`confirmed_price_today`), nhắc nhẹ nhấn giỏ hàng góc trái.
   - Lưu ý: Chỉ dùng 5 giá trị `beat` hợp lệ là `"hook"`, `"context"`, `"fact"`, `"con"`, `"cta"`.
4. CẤM TUYỆT ĐỐI "MÙI AI / VĂN VIẾT" & TỐI ƯU GIỌNG ĐỌC TTS:
   - CẤM các cụm từ sáo rỗng: {{banned_phrases}}.
   - Viết theo **văn nói tiếng Việt tự nhiên**, câu ngắn xen câu vừa, có nhịp ngắt thở (dấu phẩy, chấm rõ ràng để VieNeu-TTS đọc có nhấn nhá).
5. NHÃN PILL NGẮN (`label`): Tối đa **22–28 ký tự** (vd: `Cảnh báo trước khi mua`, `★ 4.6 Review thật`, `Điểm trừ cần biết`, `Giá hôm nay: 105k`). KHÔNG đưa tên sản phẩm dài vào `label`.
6. ĐỒNG BỘ 1-1 & TUÂN THỦ CHÍNH SÁCH TIKTOK SHOP:
   - `display_text`: Không Markdown ** __ #, không URL, không tên riêng cá nhân.
   - `tts_text`: Bám sát 100% nội dung `display_text`, giữ dấu tiếng Việt rõ ràng, chỉ phiên âm giá/viết tắt (`105k` -> `một trăm lẻ năm nghìn`, `ko` -> `không`).
   - TUYỆT ĐỐI TRÁNH từ cấm: chữa khỏi, trị dứt điểm, cam kết 100%, tốt nhất/rẻ nhất thị trường, trắng bật tông sau 1 đêm.
   - TUYỆT ĐỐI KHÔNG bịa tính năng, thông số hoặc feedback không có trong dữ liệu gốc.
7. MEME & ÂM THANH: **KHÔNG chèn meme** (`meme_id: null` cho mọi scene). Chỉ được gắn tối đa 1–2 `sfx_id` loại `transition` nhẹ ở hook/chuyển cảnh.
8. `cta_text`: Ngắn gọn, chỉ rõ nút giỏ hàng góc trái kèm giá (vd: `👇 Nhấn giỏ hàng góc trái — Nay còn 105k`).
9. CAPTION & HASHTAGS:
   - `caption`: Ngắn gọn, tự nhiên kiểu người dùng thật chia sẻ, có câu hỏi nhẹ hoặc nhắc xem giỏ hàng, KHÔNG vi phạm chính sách TikTok Shop.
   - `hashtags`: 3–5 hashtag đúng tên/ngành hàng sản phẩm, KHÔNG dùng hashtag rác như `#fyp`, `#xuhuong`, `#viral`.
{{extra_instruction}}
DỮ LIỆU ĐẦU VÀO:
{{payload_json}}"""

DEFAULT_AFFILIATE_PASS2 = """Bạn là **Giám khảo Retention TikTok & Kiểm duyệt viên Chính sách TikTok Shop khó tính**.
NHIỆM VỤ: Chỉ đọc JSON đầu vào bên dưới (TUYỆT ĐỐI KHÔNG gọi tool), rà soát và **CHUỐT LẠI** kịch bản nháp Affiliate từ Pass 1 để cuốn hơn, đời hơn, đúng số từ và an toàn chính sách, rồi trả về JSON đúng schema `AffiliateAiPlan`.

THÔNG SỐ MỤC TIÊU:
- Khung độ dài bắt buộc: **{{word_range}} từ tiếng Việt ({{sec_range}})** (bản nháp hiện có khoảng **{{draft_words}} từ**).
- Phong cách: {{style_guide}}
- Cụm từ văn viết / mùi AI bị CẤM: {{banned_phrases}}.

CHECKLIST BẮT BUỘC KHI CHUỐT LẠI:
1. **Kiểm tra tổng số từ `tts_text`:**
   - Nếu đang thiếu so với khung **{{word_range}} từ**, HÃY đào sâu thêm chi tiết trải nghiệm thật, cảm giác dùng hoặc so sánh đáng tiền từ `source_data.tiktok_shop_reviews` và `source_data.tiktok_shop_facts` — **TUYỆT ĐỐI KHÔNG bịa đặt dữ liệu sai nguồn**.
   - Nếu vượt quá khung từ, gọt lại các câu thừa mà vẫn giữ đủ 5 nhịp.
2. **Soi Hook 3 giây đầu & Re-hook giữa video:**
   - Hook (Scene 1) ≤15 từ, tạo **Open Loop**, không sến, không mùi quảng cáo. Nếu yếu, chọn câu sắc nhất từ `hook_candidates` hoặc viết lại cho đời thường, thẳng thắn hơn.
   - Giữa video bắt buộc có ít nhất 1 câu **Re-hook** kéo chú ý trở lại.
   - Loại bỏ sạch cụm từ mùi AI (`{{banned_phrases}}`). Đảm bảo ngắt dấu phẩy/chấm tự nhiên cho VieNeu-TTS.
3. **Đồng bộ 1-1 & An toàn chính sách TikTok Shop:**
   - `display_text` và `tts_text` đồng bộ 1-1 (chỉ phiên âm giá/số/viết tắt trong `tts_text`).
   - Quét sạch từ cấm chính sách: chữa khỏi, trị dứt điểm, cam kết 100%, tốt nhất/rẻ nhất thị trường, trắng bật tông sau 1 đêm.
   - Giữ `meme_id: null` cho mọi scene, `label` ≤28 ký tự, `beat` thuộc `["hook", "context", "fact", "con", "cta"]`, `sfx_id` hợp lệ từ `assets_catalog.sfx`.
   - Giữ `caption` tự nhiên và 3–5 `hashtags` sạch (không `#fyp`, `#xuhuong`, `#viral`).
4. Trả về đúng Pydantic JSON schema cuối cùng (`AffiliateAiPlan`).
{{extra_instruction}}
KỊCH BẢN NHÁP TỪ PASS 1:
{{draft_json}}

DỮ LIỆU GỐC & CATALOG:
{{payload_json}}"""

DEFAULT_STYLE_GUIDES: dict[StoryStyle, tuple[str, str, str]] = {
    "auto": (
        "Tự động chọn giọng review",
        "Tự chọn giọng chia sẻ phù hợp nhất với ngành hàng và dữ liệu review.",
        "Tự đánh giá nhóm sản phẩm và sắc thái review thật để chọn giọng chia sẻ chân thật, dễ tin và cuốn người xem nhất.",
    ),
    "drama_story": (
        "Drama / Hóng biến",
        "Kể như vừa gặp tình huống dở khóc dở cười trước khi tìm ra sản phẩm.",
        "Phong cách Hóng biến kịch tính: mở đầu bằng một tình huống éo le/cảnh báo gây tò mò, đẩy cảm xúc tăng dần rồi mới bẻ lái sang kết quả trải nghiệm thật và điểm trừ thẳng thắn.",
    ),
    "sarcastic_roast": (
        "Cà khịa / Hài mặn",
        "Chọc nhẹ những quảng cáo thổi phồng hoặc kỳ vọng ảo rồi chốt bằng sự thật.",
        "Phong cách Cà khịa hài mặn: thẳng tưng, dí dỏm vừa phải, bóc mẽ nhẹ mấy lời quảng cáo quá đà rồi đưa bằng chứng trải nghiệm thực tế và ai thực sự nên mua.",
    ),
    "debate_2_sides": (
        "Tranh luận 2 phe",
        "Đặt rõ phe khen — phe chê từ review thật để tạo cảm giác khách quan.",
        "Phong cách Tranh luận 2 phe: trình bày công bằng lý do người khen hết lời và lý do người khó tính vẫn chê, rồi kết luận rõ ràng ai hợp để chốt và ai nên bỏ qua.",
    ),
    "deep_insight": (
        "Góc khuất / Thực tế",
        "Bóc sự thật đằng sau món đồ, tập trung vào giá trị thực tế so với số tiền bỏ ra.",
        "Phong cách Bóc sự thật / Góc nhìn ngược: điềm tĩnh, thẳng thắn như người trong nghề chia sẻ, phân tích vì sao món này đáng (hoặc chưa đáng) từng đồng so với kỳ vọng số đông.",
    ),
}


def register_affiliate_prompts() -> None:
    templates = [
        prompt_library.PromptTemplate(
            id=AFFILIATE_PASS1_ID,
            scope=AFFILIATE_SCOPE,
            stage="pass1",
            name="Affiliate — Pass 1: Biên kịch Fusion (5 nhịp)",
            description="Prompt chính dựng kịch bản UGC Affiliate kết hợp hook Threads + review TikTok Shop theo cấu trúc 5 nhịp giữ chân.",
            placeholders=[
                "style_guide",
                "word_range",
                "sec_range",
                "scene_range",
                "banned_phrases",
                "extra_instruction",
                "payload_json",
            ],
            content=DEFAULT_AFFILIATE_PASS1,
        ),
        prompt_library.PromptTemplate(
            id=AFFILIATE_PASS2_ID,
            scope=AFFILIATE_SCOPE,
            stage="pass2",
            name="Affiliate — Pass 2: Giám khảo & Duyệt chính sách",
            description="Prompt tự chấm điểm, bổ sung trải nghiệm từ nguồn gốc, chuốt Hook/Re-hook, xóa mùi AI và lọc từ cấm TikTok Shop.",
            placeholders=[
                "word_range",
                "sec_range",
                "draft_words",
                "style_guide",
                "banned_phrases",
                "extra_instruction",
                "draft_json",
                "payload_json",
            ],
            content=DEFAULT_AFFILIATE_PASS2,
        ),
    ]
    for style_key, tpl_id in AFFILIATE_STYLE_IDS.items():
        name, desc, content = DEFAULT_STYLE_GUIDES[style_key]
        templates.append(
            prompt_library.PromptTemplate(
                id=tpl_id,
                scope=AFFILIATE_SCOPE,
                stage="style",
                name=f"Affiliate Phong cách — {name}",
                description=desc,
                placeholders=[],
                content=content,
            )
        )
    prompt_library.register_defaults(AFFILIATE_SCOPE, templates)


def get_affiliate_style_guide(
    story_style: str | None = DEFAULT_STORY_STYLE,
    *,
    store_path: Path | None = None,
) -> str:
    key = normalize_story_style(story_style)
    tpl_id = AFFILIATE_STYLE_IDS[key]
    kwargs = {"store_path": store_path} if store_path is not None else {}
    try:
        return prompt_library.get_template_content(tpl_id, **kwargs).strip()
    except KeyError:
        return DEFAULT_STYLE_GUIDES[key][2]


register_affiliate_prompts()
