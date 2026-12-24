// Demo exhibits (specs/22 §5): every number and name here is invented. Two exhibits of the demo cases and a
// gallery with one of each chart type (specs/19 F35), so Part 1 in the demo and the preview show them all.

const fence = (...lines) => ['```chart', ...lines, '```'].join('\n');
const text = (...parts) => parts.join('\n\n');

export const BL_EXHIBITS = {
  'MOCK-BL-EX1': {
    title_en: 'Exhibit 1 · Forecast and sales, six SKUs, last 4 weeks (demo)',
    title_vi: 'Bảng 1 · Forecast và doanh số, sáu SKU, 4 tuần gần nhất (demo)',
    md_en: text(
      fence('type: bar', 'unit: cases', '| SKU | Forecast | Sales |', '|---|---|---|', '| SKU-01 | 1200 | 1050 |', '| SKU-02 | 800 | 910 |', '| SKU-03 | 450 | 210 |', '| SKU-04 | 2000 | 1960 |', '| SKU-05 | 300 | 330 |', '| SKU-06 | 650 | 400 |'),
      '| SKU | Sales − forecast | Stock cover (weeks) |\n|---|---|---|\n| SKU-01 | -150 | 3.1 |\n| SKU-02 | 110 | 1.4 |\n| SKU-03 | -240 | ==9.8== |\n| SKU-04 | -40 | 2.2 |\n| SKU-05 | 30 | 1.9 |\n| SKU-06 | -250 | 6.5 |\n| Total | -540 | 3.0 |',
      'All numbers are invented for the demo.'),
    md_vi: text(
      fence('type: bar', 'unit: thùng', '| SKU | Forecast | Doanh số |', '|---|---|---|', '| SKU-01 | 1200 | 1050 |', '| SKU-02 | 800 | 910 |', '| SKU-03 | 450 | 210 |', '| SKU-04 | 2000 | 1960 |', '| SKU-05 | 300 | 330 |', '| SKU-06 | 650 | 400 |'),
      '| SKU | Doanh số − forecast | Số tuần tồn kho |\n|---|---|---|\n| SKU-01 | -150 | 3,1 |\n| SKU-02 | 110 | 1,4 |\n| SKU-03 | -240 | ==9,8== |\n| SKU-04 | -40 | 2,2 |\n| SKU-05 | 30 | 1,9 |\n| SKU-06 | -250 | 6,5 |\n| Tổng | -540 | 3,0 |',
      'Mọi con số đều là số giả định cho bản demo.'),
  },
  'MOCK-BL-EX2': {
    title_en: 'Exhibit 2 · Lost cases by reason, last month (demo)',
    title_vi: 'Bảng 2 · Số thùng bị mất theo lý do, tháng trước (demo)',
    md_en: text(
      fence('type: pareto', 'unit: cases', 'highlight: Stock-out', '| Reason | Lost cases |', '|---|---|', '| Stock-out | 420 |', '| Late truck | 260 |', '| Order cut-off missed | 130 |', '| Wrong price in the system | 90 |', '| Damaged goods | 60 |', '| Other | 40 |'),
      '- Weekly capacity: 4,800 cases\n- Planned output: 4,350 cases\n- Frozen zone: 2 weeks\n- Target fill rate: 95%',
      '**Note:** a changeover costs about *3 hours* of output.'),
    md_vi: text(
      fence('type: pareto', 'unit: thùng', 'highlight: Hết hàng', '| Lý do | Số thùng bị mất |', '|---|---|', '| Hết hàng | 420 |', '| Xe đến trễ | 260 |', '| Trễ giờ chốt đơn | 130 |', '| Sai giá trên hệ thống | 90 |', '| Hàng bị hư hỏng | 60 |', '| Khác | 40 |'),
      '- Công suất tuần: 4.800 thùng\n- Sản lượng kế hoạch: 4.350 thùng\n- Vùng đóng băng: 2 tuần\n- Fill rate mục tiêu: 95%',
      '**Lưu ý:** mỗi lần chuyển đổi tốn khoảng *3 giờ* sản lượng.'),
  },

  // ---- gallery: one of each chart type, each with other options
  'MOCK-BL-G-BAR': {
    title_en: 'Gallery · Bar: fill rate by week against the target (demo)',
    title_vi: 'Mẫu · Biểu đồ cột: fill rate theo tuần so với mục tiêu (demo)',
    md_en: fence('type: bar', 'highlight: W3; W6', 'target: 95% | Target', 'y_title: Fill rate', 'x_title: Week', '| Week | Fill rate |', '|---|---|', '| W1 | 96% |', '| W2 | 94% |', '| W3 | 81% |', '| W4 | 92% |', '| W5 | 97% |', '| W6 | 78% |', '| W7 | 93% |', '| W8 | 95% |'),
    md_vi: fence('type: bar', 'highlight: T3; T6', 'target: 95% | Mục tiêu', 'y_title: Fill rate', 'x_title: Tuần', '| Tuần | Fill rate |', '|---|---|', '| T1 | 96% |', '| T2 | 94% |', '| T3 | 81% |', '| T4 | 92% |', '| T5 | 97% |', '| T6 | 78% |', '| T7 | 93% |', '| T8 | 95% |'),
  },
  'MOCK-BL-G-HBAR': {
    title_en: 'Gallery · Horizontal bar: hours lost by cause (demo)',
    title_vi: 'Mẫu · Biểu đồ thanh ngang: số giờ mất theo nguyên nhân (demo)',
    md_en: fence('type: hbar', 'unit: hours', 'sort: desc', 'highlight: Waiting for materials from the warehouse', '| Cause | Hours lost |', '|---|---|', '| Changeover longer than planned | 14.5 |', '| Waiting for materials from the warehouse | 22 |', '| Machine breakdown | 9.5 |', '| Quality check repeated | 6 |', '| Short of people on the night shift | 11 |'),
    md_vi: fence('type: hbar', 'unit: giờ', 'sort: desc', 'highlight: Chờ nguyên vật liệu từ kho', '| Nguyên nhân | Số giờ mất |', '|---|---|', '| Chuyển đổi lâu hơn kế hoạch | 14.5 |', '| Chờ nguyên vật liệu từ kho | 22 |', '| Máy hỏng | 9.5 |', '| Kiểm tra chất lượng lại | 6 |', '| Thiếu người ca đêm | 11 |'),
  },
  'MOCK-BL-G-STACKED': {
    title_en: 'Gallery · Stacked: stock by age and warehouse (demo)',
    title_vi: 'Mẫu · Cột chồng: tồn kho theo tuổi hàng và kho (demo)',
    md_en: fence('type: stacked', 'unit: pallets', '| Warehouse | Under 30 days | 30–60 days | Over 60 days |', '|---|---|---|---|', '| North | 420 | 180 | 60 |', '| Central | 260 | 140 | 150 |', '| South | 610 | 220 | 90 |', '| Export | 190 | 40 | 20 |'),
    md_vi: fence('type: stacked', 'unit: pallet', '| Kho | Dưới 30 ngày | 30–60 ngày | Trên 60 ngày |', '|---|---|---|---|', '| Miền Bắc | 420 | 180 | 60 |', '| Miền Trung | 260 | 140 | 150 |', '| Miền Nam | 610 | 220 | 90 |', '| Xuất khẩu | 190 | 40 | 20 |'),
  },
  'MOCK-BL-G-LINE': {
    title_en: 'Gallery · Line: weekly demand, this year and last year (demo)',
    title_vi: 'Mẫu · Biểu đồ đường: nhu cầu theo tuần, năm nay và năm trước (demo)',
    md_en: fence('type: line', 'unit: cases', 'x_title: Week', 'highlight: W7', 'labels: off', 'y_min: 900', '| Week | This year | Last year |', '|---|---|---|', '| W1 | 1120 | 1060 |', '| W2 | 1150 | 1080 |', '| W3 | 1135 | 1110 |', '| W4 | 1190 | 1095 |', '| W5 | 1240 | 1130 |', '| W6 | 1310 | 1150 |', '| W7 | 1480 | 1140 |', '| W8 | 1390 | 1175 |', '| W9 | 1330 | 1190 |', '| W10 | 1345 | 1205 |'),
    md_vi: fence('type: line', 'unit: thùng', 'x_title: Tuần', 'highlight: T7', 'labels: off', 'y_min: 900', '| Tuần | Năm nay | Năm trước |', '|---|---|---|', '| T1 | 1120 | 1060 |', '| T2 | 1150 | 1080 |', '| T3 | 1135 | 1110 |', '| T4 | 1190 | 1095 |', '| T5 | 1240 | 1130 |', '| T6 | 1310 | 1150 |', '| T7 | 1480 | 1140 |', '| T8 | 1390 | 1175 |', '| T9 | 1330 | 1190 |', '| T10 | 1345 | 1205 |'),
  },
  'MOCK-BL-G-COMBO': {
    title_en: 'Gallery · Bar and line: output and line utilisation (demo)',
    title_vi: 'Mẫu · Cột và đường: sản lượng và mức sử dụng dây chuyền (demo)',
    md_en: fence('type: combo', 'unit: cases', 'line: Utilisation', 'axis2: Utilisation', 'target: 85% | Plan', '| Month | Output | Utilisation |', '|---|---|---|', '| Jan | 18200 | 78% |', '| Feb | 15400 | 66% |', '| Mar | 21300 | 88% |', '| Apr | 22100 | 91% |', '| May | 20500 | 84% |', '| Jun | 23800 | 97% |'),
    md_vi: fence('type: combo', 'unit: thùng', 'line: Mức sử dụng', 'axis2: Mức sử dụng', 'target: 85% | Kế hoạch', '| Tháng | Sản lượng | Mức sử dụng |', '|---|---|---|', '| Th1 | 18200 | 78% |', '| Th2 | 15400 | 66% |', '| Th3 | 21300 | 88% |', '| Th4 | 22100 | 91% |', '| Th5 | 20500 | 84% |', '| Th6 | 23800 | 97% |'),
  },
  'MOCK-BL-G-PARETO': {
    title_en: 'Gallery · Pareto: customer complaints by type (demo)',
    title_vi: 'Mẫu · Pareto: khiếu nại của khách hàng theo loại (demo)',
    md_en: fence('type: pareto', 'unit: complaints', 'table: show', '| Type | Complaints |', '|---|---|', '| Late delivery | 48 |', '| Wrong quantity | 31 |', '| Damaged carton | 12 |', '| Invoice error | 7 |', '| Short shelf life | 5 |', '| Wrong item | 4 |', '| Other | 3 |'),
    md_vi: fence('type: pareto', 'unit: khiếu nại', 'table: show', '| Loại | Số khiếu nại |', '|---|---|', '| Giao trễ | 48 |', '| Sai số lượng | 31 |', '| Thùng bị hư | 12 |', '| Sai hoá đơn | 7 |', '| Hạn dùng ngắn | 5 |', '| Giao nhầm hàng | 4 |', '| Khác | 3 |'),
  },
  'MOCK-BL-G-SCATTER': {
    title_en: 'Gallery · Scatter: forecast error and stock cover (demo)',
    title_vi: 'Mẫu · Phân tán: sai số forecast và số tuần tồn kho (demo)',
    md_en: fence('type: scatter', 'highlight: SKU-03; SKU-08', 'target: 4 | Cover limit', '| SKU | Forecast error | Stock cover (weeks) |', '|---|---|---|', '| SKU-01 | 12% | 3.1 |', '| SKU-02 | 14% | 1.4 |', '| SKU-03 | 53% | 9.8 |', '| SKU-04 | 4% | 2.2 |', '| SKU-05 | 10% | 1.9 |', '| SKU-06 | 38% | 6.5 |', '| SKU-07 | 22% | 3.6 |', '| SKU-08 | 47% | 1.2 |', '| SKU-09 | 28% | 4.7 |'),
    md_vi: fence('type: scatter', 'highlight: SKU-03; SKU-08', 'target: 4 | Giới hạn tồn kho', '| SKU | Sai số forecast | Số tuần tồn kho |', '|---|---|---|', '| SKU-01 | 12% | 3.1 |', '| SKU-02 | 14% | 1.4 |', '| SKU-03 | 53% | 9.8 |', '| SKU-04 | 4% | 2.2 |', '| SKU-05 | 10% | 1.9 |', '| SKU-06 | 38% | 6.5 |', '| SKU-07 | 22% | 3.6 |', '| SKU-08 | 47% | 1.2 |', '| SKU-09 | 28% | 4.7 |'),
  },
  'MOCK-BL-G-WATERFALL': {
    title_en: 'Gallery · Waterfall: from opening to closing stock (demo)',
    title_vi: 'Mẫu · Thác nước: từ tồn đầu kỳ đến tồn cuối kỳ (demo)',
    md_en: fence('type: waterfall', 'unit: cases', '| Step | Cases |', '|---|---|', '| Opening stock | 5200 |', '| Production | 3100 |', '| Returns | 250 |', '| Available stock | total |', '| Sales | -4350 |', '| Write-off | -400 |', '| Closing stock | total |'),
    md_vi: fence('type: waterfall', 'unit: thùng', '| Bước | Số thùng |', '|---|---|', '| Tồn đầu kỳ | 5200 |', '| Sản xuất | 3100 |', '| Hàng trả về | 250 |', '| Tồn sẵn có | total |', '| Bán ra | -4350 |', '| Huỷ hàng | -400 |', '| Tồn cuối kỳ | total |'),
  },
};

/** Exhibits of the six Section A questions of the demo (three per case). */
export const BL_EXHIBITS_OF = {
  1: ['MOCK-BL-EX1'],
  2: ['MOCK-BL-EX1', 'MOCK-BL-G-LINE', 'MOCK-BL-G-COMBO'],
  3: ['MOCK-BL-EX1', 'MOCK-BL-G-BAR', 'MOCK-BL-G-HBAR'],
  4: ['MOCK-BL-EX2'],
  5: ['MOCK-BL-EX2', 'MOCK-BL-G-STACKED', 'MOCK-BL-G-SCATTER'],
  6: ['MOCK-BL-EX2', 'MOCK-BL-G-PARETO', 'MOCK-BL-G-WATERFALL'],
};
