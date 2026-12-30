"""Default editable prompt templates for the Threads 2-Pass AI Script Director."""

from __future__ import annotations

from pathlib import Path

from core import prompt_library
from core.director_presets import DEFAULT_STORY_STYLE, StoryStyle, normalize_story_style

THREADS_SCOPE = "threads"
THREADS_PASS1_ID = "threads_pass1_writer"
THREADS_PASS2_ID = "threads_pass2_critic"

THREADS_STYLE_IDS: dict[StoryStyle, str] = {
    "auto": "threads_style_auto",
    "drama_story": "threads_style_drama_story",
    "sarcastic_roast": "threads_style_sarcastic_roast",
    "debate_2_sides": "threads_style_debate_2_sides",
    "deep_insight": "threads_style_deep_insight",
}

DEFAULT_THREADS_PASS1 = """Bạn là Đạo diễn Kịch bản TikTok chuyên chuyển thể bài viết + bình luận Threads thành video kể chuyện cuốn hút, giữ chân người xem cực cao.
{{tool_instruction}}
PHONG CÁCH KỂ CHUYỆN ĐANG CHỌN:
{{style_guide}}

QUY TẮC BẮT BUỘC:
1. ĐỘ DÀI BẮT BUỘC (RETENTION): Tổng số từ của toàn bộ `tts_text` trong các scenes PHẢI nằm trong khoảng **{{word_range}} từ tiếng Việt ({{sec_range}})**, chọn khoảng **{{scene_range}} scenes** (1 bài gốc + các comment đắt giá có chiều sâu) để câu chuyện có cao trào trọn vẹn, không bị cụt ngủn.
2. TƯ DUY CHỌN HOOK (`hook_candidates`):
   - Trước khi viết Scene 1, hãy tự nghĩ **3 phương án Hook** thật sắc và ghi vào trường `hook_candidates: list[str]`.
   - Chọn phương án gây tò mò/mâu thuẫn mạnh nhất để mở đầu Scene 1 (`source_type: "post"`).
3. CẤU TRÚC 5 NHỊP GIỮ CHÂN (RETENTION ARC — BẮT BUỘC):
   - **0–3s (Hook + Open Loop):** Câu mở đầu ≤15 từ đánh thẳng mâu thuẫn/sự thật gây bất ngờ. Mở ra 1 câu hỏi hoặc khoảng trống thông tin và **tuyệt đối không giải đáp ngay**.
   - **3–15s (Setup có cảm xúc):** Đi thẳng vào cốt truyện/tình huống thực tế, cắt bỏ mọi lời chào mào đầu dài dòng, dùng ngôn ngữ nói đời thường.
   - **15–30s (Escalation + Re-hook giữa video):** Bắt buộc có ít nhất 1 câu **Re-hook** ở giữa kịch bản để giữ người xem không lướt qua (ví dụ kiểu: "Khoan, tới khúc này mới cấn...", "Chưa hết đâu, đọc tới comment này mới sốc...", "Nhưng cái đáng nói nhất lại nằm ở điểm này...").
   - **30–45s (Twist / Cao trào đỉnh điểm):** Đẩy comment mặn nhất, bẻ lái bất ngờ nhất hoặc phản biện gắt nhất lên cao trào.
   - **45–52s (Payoff + Chốt mồi tranh luận):** Đóng vòng lặp đã mở ở giây đầu + tung 1 câu kết ngắn kích thích người xem chọn phe bình luận.
4. CẤM TUYỆT ĐỐI "MÙI AI / VĂN VIẾT" & TỐI ƯU GIỌNG ĐỌC TTS:
   - CẤM các cụm từ sáo rỗng: {{banned_phrases}}.
   - Bắt buộc viết theo **văn nói tiếng Việt tự nhiên**, câu ngắn xen câu vừa, có nhịp ngắt thở (dấu phẩy, dấu chấm rõ ràng để VieNeu-TTS đọc có nhấn nhá, không bị đều đều).
5. NHỊP DỰNG & LỌC COMMENT:
   - Chỉ lấy bình luận của NGƯỜI XEM KHÁC (tuyệt đối KHÔNG lấy câu trả lời của chủ bài viết, KHÔNG lấy câu vô nghĩa kiểu 'mình gửi ảnh rồi nha', '4K', 'hóng', 'xin link', tag tên).
   - Chọn các comment đắt giá bám sát dữ liệu gốc, sắp xếp tăng dần độ kịch tính/bất ngờ. KHÔNG tự bịa ra comment sai nguồn dữ liệu đầu vào.
6. TÁCH ĐÔI & ĐỒNG BỘ 1-1 VĂN BẢN MỖI SCENE:
   - `display_text`: Văn bản sạch hiển thị trên thẻ Threads (tối đa 3–5 dòng, không Markdown ** __ #, không URL). Được phép sửa lỗi gõ sai dấu tiếng Việt rõ ràng theo ngữ cảnh, giữ nguyên giọng văn tự nhiên.
   - `tts_text`: PHẢI bám sát 100% nội dung và cấu trúc của `display_text`. CHỈ ĐƯỢC PHÉP phiên âm số, ký hiệu, viết tắt, teencode (vd: `ko`->`không`, `dc`->`được`, `500k`->`năm trăm ca`, `ngày 15`->`ngày mười lăm`, `%`->`phần trăm`, `:`->`,`). CẤM tự thêm từ cảm thán hoặc viết lại câu làm sai khác với `display_text`.
7. ĐẠO DIỄN ÂM THANH & HÌNH ẢNH:
   - Chọn `bgm_mood` (`funny_upbeat`, `drama_tension`, `chill`, `sad`) và `bgm_id` khớp trong `assets_catalog.bgm`.
   - Bài gốc (`source_type: "post"`) dùng `voice_role: "narrator"`; nếu `post.has_image` là true thì đặt `use_original_image: true`.
{{vision_rule}}
   - Các comment (`source_type: "comment"`) luân phiên `voice_role` Nam/Nữ (`comment_female_1`, `comment_male_1`, `comment_female_2`, `comment_male_2`).
   - Chọn `meme_id` từ `assets_catalog.memes`: CHỈ dùng **1–2 meme ngắn** ở đúng điểm nhấn để tạo pattern interrupt (CHỈ cho scene không có ảnh meme bình luận), `meme_duration` từ **1.2 đến 2.2** giây, `meme_trigger` là `"after_tts"`.
   - Chọn `sfx_id` từ `assets_catalog.sfx`: nếu scene đã có `meme_id` có `has_audio: true` thì KHÔNG chọn SFX loại `reaction` (chỉ tối đa SFX `transition` đầu cảnh, hoặc null).
   - `source_code` và `username` phải khớp với dữ liệu đầu vào.
8. CAPTION & HASHTAGS:
   - `caption`: 1–2 dòng ngắn gọn, tự nhiên, kết bằng 1 câu hỏi mở khơi gợi phe phái/ý kiến người xem để kéo bình luận.
   - `hashtags`: 3–5 hashtag tiếng Việt đúng ngách nội dung video, KHÔNG dùng hashtag rác như `#fyp`, `#xuhuong`, `#viral`.
{{extra_instruction}}
DỮ LIỆU ĐẦU VÀO:
{{payload_json}}"""

DEFAULT_THREADS_PASS2 = """Bạn là **Giám khảo Retention TikTok & Biên tập viên khó tính**.
NHIỆM VỤ: Chỉ đọc dữ liệu JSON bên dưới (TUYỆT ĐỐI KHÔNG gọi tool, KHÔNG đọc/sửa file trong workspace), chấm điểm và **CHUỐT LẠI** kịch bản nháp từ Pass 1 để đạt chuẩn giữ chân cao nhất rồi trả về 1 JSON hợp lệ đúng schema `AIScriptPlan`.

THÔNG SỐ MỤC TIÊU:
- Khung độ dài bắt buộc: **{{word_range}} từ tiếng Việt ({{sec_range}})** (hiện bản nháp đang có khoảng **{{draft_words}} từ**).
- Phong cách: {{style_guide}}
- Cụm từ văn viết / mùi AI bị CẤM: {{banned_phrases}}.

CHECKLIST BẮT BUỘC KHI CHUỐT LẠI:
1. **Kiểm tra tổng số từ `tts_text`:**
   - Nếu đang thiếu so với khung **{{word_range}} từ**, HÃY tự bổ sung thêm 1–2 comment đắt giá từ `source_data.comments` (hoặc giữ nguyên ý sâu hơn từ bài gốc) — **TUYỆT ĐỐI KHÔNG bịa đặt dữ liệu sai nguồn**, KHÔNG lấy bình luận của chủ bài viết.
   - Nếu đang quá dài so với **{{word_range}} từ**, cắt gọn các câu lê thê mà vẫn giữ trọn 5 nhịp.
2. **Soi Hook 3 giây đầu & Re-hook giữa video:**
   - Câu mở đầu Scene 1 phải ≤15 từ, đánh thẳng mâu thuẫn + tạo **Open Loop** (chưa giải đáp ngay). Nếu nhạt hoặc dài dòng, chọn câu hay nhất từ `hook_candidates` hoặc viết lại cho sắc, đời thường hơn.
   - Đảm bảo giữa video có ít nhất 1 câu **Re-hook** giữ nhịp tự nhiên (vd: "Khoan, tới khúc này mới cấn...", "Chưa hết đâu, đọc tới comment này mới sốc...").
   - Loại bỏ sạch mọi cụm từ sáo rỗng / mùi AI (`{{banned_phrases}}`). Đảm bảo câu văn có dấu phẩy, dấu chấm ngắt thở tự nhiên cho VieNeu-TTS.
3. **Rà soát đồng bộ 1-1 & tính hợp lệ kỹ thuật:**
   - `display_text` và `tts_text` trong từng scene PHẢI đồng bộ 1-1 (chỉ phiên âm số/viết tắt/teencode trong `tts_text`).
   - Giữ nguyên `source_code` và `username` khớp `source_data`.
   - Kiểm tra `bgm_id`, `meme_id`, `sfx_id` đều hợp lệ từ `assets_catalog` (scene comment đã có `has_image: true` thì đặt `meme_id: null`; `meme_duration` trong 1.2–2.2s, `meme_trigger: "after_tts"`).
   - Giữ `caption` hấp dẫn có câu hỏi chọn phe và 3–5 `hashtags` sạch (không `#fyp`, `#xuhuong`, `#viral`).
4. Trả về đúng Pydantic JSON schema cuối cùng (`AIScriptPlan`).
{{extra_instruction}}
KỊCH BẢN NHÁP TỪ PASS 1:
{{draft_json}}

DỮ LIỆU GỐC & CATALOG:
{{payload_json}}"""

DEFAULT_STYLE_GUIDES: dict[StoryStyle, tuple[str, str, str]] = {
    "auto": (
        "Tự động chọn giọng kể",
        "Tự chọn giọng kể khớp nhất với sắc thái bài viết và bình luận gốc.",
        "Tự đánh giá sắc thái của bài gốc (hài hước, drama, tranh cãi hay sâu sắc) và chọn nhịp kể tự nhiên, cuốn hút nhất.",
    ),
    "drama_story": (
        "Drama / Hóng biến",
        "Giọng kể dồn dập, nhấn mạnh mâu thuẫn, bẻ lái và cú twist cuối.",
        "Phong cách Hóng biến kịch tính: mở đầu gây sốc, dẫn dắt như đang kể chuyện nóng cho bạn thân nghe, tăng dần độ căng và giữ cú bẻ lái (twist) đến gần cuối mới bung ra.",
    ),
    "sarcastic_roast": (
        "Cà khịa / Hài mặn",
        "Giọng châm biếm nhẹ nhàng, ưu tiên comment đối đáp mặn mòi, tỉnh bơ.",
        "Phong cách Cà khịa hài mặn: ngắn gọn, nhịp nhanh, chêm các comment tỉnh bơ nhưng thấm đòn, tuyệt đối không gượng ép hài nhảm hay xúc phạm quá đà.",
    ),
    "debate_2_sides": (
        "Tranh luận 2 phe",
        "Đặt 2 góc nhìn đối lập rõ rệt để người xem muốn chọn phe dưới bình luận.",
        "Phong cách Tranh luận 2 phe: giữ thế cân bằng kịch tính giữa phe ủng hộ và phe phản đối, đẩy 2 comment sắc nhất đấu trực diện ở cao trào rồi hỏi thẳng người xem đứng về phe nào.",
    ),
    "deep_insight": (
        "Góc khuất / Thực tế",
        "Bóc sự thật trần trụi, đi ngược số đông bằng góc nhìn sâu sắc.",
        "Phong cách Bóc sự thật / Góc nhìn ngược: điềm tĩnh nhưng sắc lẹm, lật lại điều mọi người hay bỏ qua, chọn các comment trải đời, sâu sắc và kết bằng một câu khiến người xem phải ngẫm.",
    ),
}


def register_threads_prompts() -> None:
    templates = [
        prompt_library.PromptTemplate(
            id=THREADS_PASS1_ID,
            scope=THREADS_SCOPE,
            stage="pass1",
            name="Threads — Pass 1: Đạo diễn viết nháp (5 nhịp)",
            description="Prompt chính dựng kịch bản nháp từ bài viết + bình luận Threads theo cấu trúc Hook → Open Loop → Re-hook → Twist → Payoff.",
            placeholders=[
                "tool_instruction",
                "style_guide",
                "word_range",
                "sec_range",
                "scene_range",
                "banned_phrases",
                "vision_rule",
                "extra_instruction",
                "payload_json",
            ],
            content=DEFAULT_THREADS_PASS1,
        ),
        prompt_library.PromptTemplate(
            id=THREADS_PASS2_ID,
            scope=THREADS_SCOPE,
            stage="pass2",
            name="Threads — Pass 2: Giám khảo & Chuốt lời",
            description="Prompt tự chấm điểm, bổ sung số từ từ nguồn gốc, chuốt Hook/Re-hook, xóa mùi AI và rà soát đồng bộ 1-1.",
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
            content=DEFAULT_THREADS_PASS2,
        ),
    ]
    for style_key, tpl_id in THREADS_STYLE_IDS.items():
        name, desc, content = DEFAULT_STYLE_GUIDES[style_key]
        templates.append(
            prompt_library.PromptTemplate(
                id=tpl_id,
                scope=THREADS_SCOPE,
                stage="style",
                name=f"Threads Phong cách — {name}",
                description=desc,
                placeholders=[],
                content=content,
            )
        )
    prompt_library.register_defaults(THREADS_SCOPE, templates)


def get_threads_style_guide(
    story_style: str | None = DEFAULT_STORY_STYLE,
    *,
    store_path: Path | None = None,
) -> str:
    key = normalize_story_style(story_style)
    tpl_id = THREADS_STYLE_IDS[key]
    kwargs = {"store_path": store_path} if store_path is not None else {}
    try:
        return prompt_library.get_template_content(tpl_id, **kwargs).strip()
    except KeyError:
        return DEFAULT_STYLE_GUIDES[key][2]


register_threads_prompts()
