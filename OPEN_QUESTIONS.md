# Open questions (owner: Quân unless stated)

1. S&OP sign-off week: W3 Thursday or W4 Tuesday–Friday? Forums are planned for W4 Tuesday afternoon.
2. IT: are Google Apps Script web apps and GitHub Pages reachable on Marico laptops and the office network? (test in week 45)
3. HR L&D: IDP weighting option (A, B or C) and where the FY28 IDP fields live in the HR system.
4. HR L&D: Blink playlist structure and who uploads; can Blink show a link to the Hub in each video description?
5. Employee code format (for input validation only; never commit real codes).
6. Finance: definition of "value" for capstone projects (baseline, run-rate vs one-off, carrying-cost rate).
7. Optional PL-300 exam line: inside or outside the L&D cap (amount in the private plan of record).
8. Legal / data protection: the Hub keeps learner names, codes and scores in a Sheet on a personal Google account. Confirm with Legal or IT that this is acceptable for the pilot, or move the Sheet and script to a Marico Google Workspace account before go-live (same steps in `backend/DEPLOY.md`).
9. Sheet editors: anyone with edit access to the Sheet can see answer keys, PIN hashes and every score, and can change the script. Keep editors to Quân and named HR L&D staff only.
10. Item wording: the private review file (`WHY_REVIEW.md`, kept outside this repository) lists seven items whose wording deserves a second look, plus every drafted "why" line. Review before the pilot.
11. Baseline v2 content (review pack v3, kept private): confirm the process facts the Part 3 items rely on (DSR authority band, S&OE approvals, driver-lock day, MPS frozen zone, Chain A order forecast, OTIF penalty, Tết shortage cap for e-commerce, SAP version, Foods shelf-life rule, 3PM first-batch sign-off, holding cost) and the Part 2 items (QWS1–7 work style, S11 rekey, S02). Fix wording in the Sheet's BaselineItems tab, never in this repository.
12. Weekly exercises (F33): Vietnamese episode titles for A2 and A3 are drafts. Please review; correct them in `docs/data/courses.json`.

    | Episode | English | Vietnamese (draft) |
    |---|---|---|
    | A2-01 | What Does the Boss Need? | Sếp cần gì? |
    | A2-02 | One Row, One Thing | Mỗi dòng, một thứ |
    | A2-03 | Totals, Not Averages | Cộng tổng, đừng lấy trung bình |
    | A2-04 | Formulas You Can Trust | Công thức đáng tin |
    | A2-05 | The Vital Few | Số ít quan trọng |
    | A2-06 | Pivot in Five Clicks | Pivot trong năm cú nhấp |
    | A2-07 | Season or Trend? | Mùa vụ hay xu hướng? |
    | A2-08 | One Chart, One Message | Một biểu đồ, một thông điệp |
    | A2-09 | Beat the Naive Forecast | Thắng dự báo naive |
    | A2-10 | Record Once, Refresh Every Monday | Ghi một lần, làm mới mỗi thứ Hai |
    | A2-11 | Ranges, Not Points | Khoảng giá trị, không phải một con số |
    | A2-12 | Fifty-Two Files, One Table | 52 file, một bảng |
    | A2-13 | Ask Why Five Times | Hỏi “Tại sao” năm lần |
    | A2-14 | A Million Rows, No Crash | Một triệu dòng, không treo máy |
    | A2-15 | Size It Before You Say It | Ước lượng độ lớn trước khi nói |
    | A2-16 | The Page That Refreshes Itself | Trang báo cáo tự làm mới |
    | A3-01 | Fluent, Fast and Wrong | Trôi chảy, nhanh và sai |
    | A3-02 | Ask Excel, Then Check It | Hỏi Excel, rồi kiểm tra lại |
    | A3-03 | From Number to Message | Từ con số đến thông điệp |
    | A3-04 | The Analyst Shows Its Work | Trợ lý phân tích cho xem cách làm |
    | A3-05 | A Tool in One File | Một công cụ trong một file |
    | A3-06 | Make the Tool Read Your File | Để công cụ đọc file của bạn |
    | A3-07 | Let Monday Run Itself | Để thứ Hai tự chạy |
    | A3-08 | When the File Arrives | Khi file vừa về |
    | A3-09 | Ask the Rulebook | Hỏi sổ quy tắc |
    | A3-10 | Ship It | Đưa vào sử dụng |

13. Weekly exercises: what do the `ticks` (0–3) count? Built as "Labs done": one tick each for the Think lab, the Build lab and the AI lab. If they mean something else, only the texts `course.weeks.ticks`, `ticks_hint` and `record` in the two i18n files change.
14. Mismatches after the new A2 and A3 episode lists (nothing changed, your decision):
    - **Objectives point at old episode numbers.** A2: 1 → 1, 2 · 2 → 3, 4 · 3 → 5, 6 · 4 → 7 · 5 → 8 (episodes 9–16 belong to no objective). A3: 1 → 2 · 2 → 3 · 3 → 4 · 4 → 5, 1 · 5 → 6 (7–10 to none). They drive "Taught in" on the course page **and** the episodes to rewatch after a checkpoint that is not passed, so learners are sent to the wrong episodes until the numbers are updated.
    - **Objective wording.** Judging by the titles, A2 objective 3 (Power Query) and objective 5 (read a Power BI page) are taught late (about episodes 12 and 16), and Pareto, seasonality, the naive forecast, ranges, five whys and sizing are in no objective.
    - **Dates.** The courses are online 4 Jan – 12 Feb 2027 (6 weeks), the checkpoint closes 19 Feb and the forum is 23 Feb; ten weeks from 4 Jan end on 14 Mar, or later with a break for the Tết week (8 Feb). Weeks 7–10 therefore fall after the online window, most of them after the checkpoint and the forum, while field work runs until 19 Mar.
    - **Next step on My learning.** The Hub suggests the checkpoint only when every episode is ticked. With 16 episodes to week 8 and the checkpoint closing in week 7, most learners will still read "watch the next episode" when it closes (the checkpoint button on the course page works at any time).
    - **Checkpoint and Predict items** were written for the old episodes: check that each item is taught by the new list, and before the checkpoint closes.
    - **Field work and KPI** (A2) still ask for a report rebuilt in Power Query, which the titles suggest comes around episode 12 (week 6).
    - **The old "ideas" and "try it" lines** of the A2 and A3 episodes are gone with the old list; the page shows "Week n" instead. Send new lines if you want them.
    - **Documents that still describe the old lists**: `courses/A2_data_to_decisions.md`, `courses/A3_ai_at_work.md`, `program/01_course_catalogue.md` (episode counts), `program/05_blink_upload_guide.md` (example).
15. Weekly exercises: people who accepted the privacy notice before F33 are not asked again, although the Hub now also keeps their weekly record (the Privacy & help page says so). Is an announcement enough, or should everyone accept again?
